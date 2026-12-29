#!/usr/bin/env python3
"""Build a compact mutual-fund market-cap exposure catalog.

The pipeline deliberately starts from normalized inputs. AMC-specific download and
worksheet adapters can evolve independently, while this module owns the stable
classification, reconciliation, provenance, and public-catalog contract.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Mapping, Sequence


SCHEMA_VERSION = "1.0.0"
CAP_BUCKETS = ("large", "mid", "small", "other", "international")
DOMESTIC_CAP_BUCKETS = ("large", "mid", "small")
DEFAULT_WEIGHT_TOLERANCE = 0.50
DEFAULT_SPLIT_TOLERANCE = 0.01


class DataValidationError(ValueError):
    """Raised when a source cannot safely produce a public exposure record."""


def clean(value: object) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", clean(value).lower()).strip("-")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parse_percent(value: object, *, field_name: str) -> float:
    text = clean(value).replace(",", "")
    if text.endswith("%"):
        text = text[:-1]
    try:
        number = float(text)
    except ValueError as exc:
        raise DataValidationError(f"Invalid {field_name}: {value!r}") from exc
    if not -100.0 <= number <= 200.0:
        raise DataValidationError(f"Out-of-range {field_name}: {number}")
    return number


def first_present(row: Mapping[str, object], names: Sequence[str]) -> str:
    for name in names:
        value = clean(row.get(name))
        if value:
            return value
    return ""


def load_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not reader.fieldnames:
            raise DataValidationError(f"CSV has no header: {path}")
        return [{clean(k): clean(v) for k, v in row.items()} for row in reader]


def load_classification(path: Path) -> dict[str, str]:
    """Load an AMFI-derived ISIN to large/mid/small mapping from normalized CSV."""

    rows = load_csv(path)
    mapping: dict[str, str] = {}
    for line_number, row in enumerate(rows, start=2):
        isin = first_present(row, ("isin", "ISIN", "security_isin")).upper()
        bucket = first_present(
            row,
            ("cap_bucket", "market_cap_category", "classification", "category"),
        ).lower()
        bucket = bucket.replace(" cap", "").replace("cap", "").strip()
        if not isin:
            continue
        if not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{10}", isin):
            raise DataValidationError(f"Invalid ISIN at {path}:{line_number}: {isin}")
        if bucket not in DOMESTIC_CAP_BUCKETS:
            raise DataValidationError(
                f"Invalid cap bucket at {path}:{line_number}: {bucket or '<blank>'}"
            )
        previous = mapping.get(isin)
        if previous and previous != bucket:
            raise DataValidationError(
                f"Conflicting classification for {isin}: {previous} vs {bucket}"
            )
        mapping[isin] = bucket
    if not mapping:
        raise DataValidationError(f"No usable classification rows in {path}")
    return mapping


def _explicit_bucket(row: Mapping[str, object]) -> str:
    bucket = first_present(row, ("cap_bucket", "bucket")).lower()
    aliases = {
        "large cap": "large",
        "mid cap": "mid",
        "small cap": "small",
        "foreign": "international",
        "foreign equity": "international",
        "international equity": "international",
        "non-cap": "other",
        "cash": "other",
    }
    return aliases.get(bucket, bucket)


def classify_holding(row: Mapping[str, object], classification: Mapping[str, str]) -> tuple[str, str]:
    """Return (bucket, reason) for one normalized holding row."""

    explicit = _explicit_bucket(row)
    if explicit:
        if explicit not in CAP_BUCKETS:
            raise DataValidationError(f"Unknown explicit cap bucket: {explicit}")
        return explicit, "explicit"

    asset_type = first_present(row, ("asset_type", "instrument_type", "asset_class")).lower()
    country = first_present(row, ("country", "domicile")).lower()
    isin = first_present(row, ("isin", "ISIN", "security_isin")).upper()

    if (
        "foreign" in asset_type
        or "international" in asset_type
        or (country and country not in {"india", "in", "ind"})
    ):
        return "international", "foreign-security"

    is_equity = any(token in asset_type for token in ("equity", "stock", "share"))
    if is_equity and isin in classification:
        return classification[isin], "amfi-isin"
    if isin in classification and not asset_type:
        return classification[isin], "amfi-isin"
    return "other", "non-cap-or-unmapped"


@dataclass
class SchemeAccumulator:
    scheme_id: str
    name: str
    amc: str
    category: str
    as_of: str
    source_url: str
    source_title: str
    source_sha256: str
    aliases: set[str] = field(default_factory=set)
    weights: dict[str, float] = field(default_factory=lambda: defaultdict(float))
    classification_reasons: Counter[str] = field(default_factory=Counter)
    holding_count: int = 0
    unmapped_equity_count: int = 0

    def add(self, bucket: str, weight: float, reason: str, asset_type: str) -> None:
        self.weights[bucket] += weight
        self.classification_reasons[reason] += 1
        self.holding_count += 1
        if reason == "non-cap-or-unmapped" and "equity" in asset_type.lower():
            self.unmapped_equity_count += 1


def _consistent(existing: str, incoming: str, label: str, scheme: str) -> str:
    if existing and incoming and existing != incoming:
        raise DataValidationError(f"Conflicting {label} for {scheme}: {existing!r} vs {incoming!r}")
    return existing or incoming


def aggregate_holdings(
    rows: Iterable[Mapping[str, object]],
    classification: Mapping[str, str],
    *,
    weight_tolerance: float = DEFAULT_WEIGHT_TOLERANCE,
) -> list[dict[str, object]]:
    schemes: dict[str, SchemeAccumulator] = {}

    for line_number, row in enumerate(rows, start=2):
        name = first_present(row, ("scheme_name", "fund_name", "scheme"))
        amc = first_present(row, ("amc", "fund_house"))
        as_of = first_present(row, ("as_of", "holdings_as_of", "portfolio_date"))
        if not name or not amc or not as_of:
            raise DataValidationError(
                f"Holdings row {line_number} requires scheme_name, amc, and as_of"
            )
        try:
            datetime.strptime(as_of, "%Y-%m-%d")
        except ValueError as exc:
            raise DataValidationError(
                f"Holdings row {line_number} has invalid as_of date: {as_of}"
            ) from exc

        raw_id = first_present(row, ("scheme_id", "fund_id"))
        scheme_id = raw_id or f"{slugify(amc)}--{slugify(name)}"
        category = first_present(row, ("category", "scheme_category")) or "Other Equity"
        source_url = first_present(row, ("source_url", "portfolio_source_url"))
        source_title = first_present(row, ("source_title",)) or f"{amc} monthly portfolio"
        source_sha256 = first_present(row, ("source_sha256", "sha256")).lower()
        if source_sha256 and not re.fullmatch(r"[a-f0-9]{64}", source_sha256):
            raise DataValidationError(
                f"Holdings row {line_number} has invalid source_sha256"
            )

        scheme = schemes.get(scheme_id)
        if not scheme:
            scheme = SchemeAccumulator(
                scheme_id=scheme_id,
                name=name,
                amc=amc,
                category=category,
                as_of=as_of,
                source_url=source_url,
                source_title=source_title,
                source_sha256=source_sha256,
            )
            schemes[scheme_id] = scheme
        else:
            scheme.name = _consistent(scheme.name, name, "scheme_name", scheme_id)
            scheme.amc = _consistent(scheme.amc, amc, "amc", scheme_id)
            scheme.category = _consistent(scheme.category, category, "category", scheme_id)
            scheme.as_of = _consistent(scheme.as_of, as_of, "as_of", scheme_id)
            scheme.source_url = _consistent(
                scheme.source_url, source_url, "source_url", scheme_id
            )
            scheme.source_sha256 = _consistent(
                scheme.source_sha256, source_sha256, "source_sha256", scheme_id
            )

        alias_text = first_present(row, ("aliases", "alias"))
        if alias_text:
            scheme.aliases.update(clean(alias) for alias in alias_text.split("|") if clean(alias))

        weight = parse_percent(
            first_present(row, ("weight_pct", "portfolio_weight_pct", "weight")),
            field_name="weight_pct",
        )
        bucket, reason = classify_holding(row, classification)
        asset_type = first_present(row, ("asset_type", "instrument_type", "asset_class"))
        scheme.add(bucket, weight, reason, asset_type)

    if not schemes:
        raise DataValidationError("No holdings supplied")

    records: list[dict[str, object]] = []
    for scheme in schemes.values():
        source_total = sum(scheme.weights.values())
        if abs(source_total - 100.0) > weight_tolerance:
            raise DataValidationError(
                f"{scheme.name} holding weights total {source_total:.6f}%, "
                f"outside {weight_tolerance:.4f}% tolerance"
            )

        # Small rounding residuals belong in Other so the public split is exact.
        scheme.weights["other"] += 100.0 - source_total
        split = {bucket: round(scheme.weights.get(bucket, 0.0), 6) for bucket in CAP_BUCKETS}
        split_total = round(sum(split.values()), 6)
        if abs(split_total - 100.0) > DEFAULT_SPLIT_TOLERANCE:
            raise DataValidationError(f"{scheme.name} exposure split does not reconcile")

        source: dict[str, object] = {
            "title": scheme.source_title,
            "url": scheme.source_url,
        }
        if scheme.source_sha256:
            source["sha256"] = scheme.source_sha256

        records.append(
            {
                "id": scheme.scheme_id,
                "name": scheme.name,
                "amc": scheme.amc,
                "category": scheme.category,
                "asOf": scheme.as_of,
                **split,
                "total": split_total,
                "source": source,
                "status": "verified" if scheme.source_url else "provisional",
                "aliases": sorted(scheme.aliases),
                "quality": {
                    "holdingCount": scheme.holding_count,
                    "unmappedEquityCount": scheme.unmapped_equity_count,
                    "sourceWeightTotal": round(source_total, 6),
                    "classificationReasons": dict(sorted(scheme.classification_reasons.items())),
                },
            }
        )

    return sorted(records, key=lambda record: (str(record["amc"]), str(record["name"])))


def build_catalog(
    funds: Sequence[Mapping[str, object]],
    *,
    generated_at: str | None = None,
    provenance: Mapping[str, object] | None = None,
) -> dict[str, object]:
    if not funds:
        raise DataValidationError("Catalog requires at least one fund")

    dates = [str(fund["asOf"]) for fund in funds]
    statuses = Counter(str(fund.get("status", "provisional")) for fund in funds)
    amcs = sorted({str(fund["amc"]) for fund in funds})
    generated_at = generated_at or datetime.now(timezone.utc).isoformat(timespec="seconds")
    return {
        "$schema": "/data/fund-exposures.schema.json",
        "schemaVersion": SCHEMA_VERSION,
        "catalogId": "india-mutual-fund-market-cap-lookthrough",
        "generatedAt": generated_at,
        "coverage": {
            "includedSchemes": len(funds),
            "includedAmcs": len(amcs),
            "amcs": amcs,
            "earliestAsOf": min(dates),
            "latestAsOf": max(dates),
            "statusCounts": dict(sorted(statuses.items())),
        },
        "methodology": {
            "percentageUnit": "percent",
            "buckets": list(CAP_BUCKETS),
            "classificationPriority": [
                "explicit normalized bucket",
                "foreign security or non-India domicile",
                "AMFI classification matched by ISIN",
                "Other",
            ],
            "otherDefinition": (
                "Cash, debt, derivatives, REIT/InvIT, unlisted or unmapped securities, "
                "and rounding residuals. Seed records may also retain overseas securities "
                "in Other when that is how the verified source workbook reports them."
            ),
            "privacy": "Portfolio calculations run in the browser; no portfolio data is stored.",
        },
        "provenance": dict(provenance or {}),
        "funds": list(funds),
    }


def write_catalog(catalog: Mapping[str, object], output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--holdings", type=Path, action="append", required=True)
    parser.add_argument("--classification", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--classification-as-of", required=True)
    parser.add_argument("--classification-url", required=True)
    parser.add_argument("--generated-at")
    parser.add_argument("--weight-tolerance", type=float, default=DEFAULT_WEIGHT_TOLERANCE)
    args = parser.parse_args(argv)

    classification = load_classification(args.classification)
    rows: list[dict[str, str]] = []
    input_files: list[dict[str, str]] = []
    for path in args.holdings:
        rows.extend(load_csv(path))
        input_files.append({"fileName": path.name, "sha256": sha256_file(path)})

    funds = aggregate_holdings(rows, classification, weight_tolerance=args.weight_tolerance)
    catalog = build_catalog(
        funds,
        generated_at=args.generated_at,
        provenance={
            "normalizedHoldingFiles": input_files,
            "classification": {
                "provider": "AMFI",
                "asOf": args.classification_as_of,
                "url": args.classification_url,
                "fileName": args.classification.name,
                "sha256": sha256_file(args.classification),
            },
        },
    )
    write_catalog(catalog, args.output)
    print(
        f"Wrote {len(funds)} funds across {catalog['coverage']['includedAmcs']} AMCs "
        f"to {args.output}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
