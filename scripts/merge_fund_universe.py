#!/usr/bin/env python3
"""Merge the ranked AMFI universe with verified market-cap exposures.

The result is a union: all ranked schemes remain searchable, and verified
schemes outside the ranked universe remain available. Missing holdings are
represented by null values and an explicit pending status.
"""

from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Mapping, Sequence

from mf_exposure_pipeline import (
    CAP_BUCKETS,
    SCHEMA_VERSION,
    DataValidationError,
    sha256_file,
    slugify,
    write_catalog,
)


def clean_display_name(raw: str) -> str:
    name = re.sub(r"\s*\((?:erstwhile|formerly)[^)]*\)", "", raw, flags=re.I)
    name = re.sub(r"\s+", " ", name).strip(" -")
    name = re.sub(r'\bOwsal\b', 'Oswal', name, flags=re.I)
    name = re.sub(r'\(\s*(?:Direct|Regular|Standard|Institutional)(?:\s+Plan)?\s*\)', '', name, flags=re.I)
    name = re.sub(r'Fund(?=Direct|Regular)', 'Fund ', name, flags=re.I)
    name = re.sub(r'^(Baroda BNP Paribas)\s+Best[- ]in[- ]Class', r'\1 ESG Best-in-Class', name, flags=re.I)
    last_fund = max(name.upper().rfind(" FUND"), name.upper().rfind(" ETF"))
    if last_fund >= 0:
        suffix_start = last_fund + len(" FUND")
        suffix = name[suffix_start:]
        option = re.search(
            r"(?:\s*[-–]\s*|\s+)"
            r"(?:DIRECT(?:\s+PLAN)?|REGULAR(?:\s+PLAN)?|STANDARD(?:\s+PLAN)?|INSTITUTIONAL(?:\s+PLAN)?|ECO(?:\s+PLAN)?|PLAN\s+[A-Z]|"
            r"GROWTH(?:\s+(?:PLAN|OPTION))?|IDCW|DIVIDEND|"
            r"PAYOUT|REINVESTMENT|ANNUAL|QUARTERLY|MONTHLY|WEEKLY|INCOME\s+DISTRIBUTION|CUMULATIVE(?:\s+OPTION)?|BONUS)\b",
            suffix,
            flags=re.I,
        )
        if option:
            name = name[: suffix_start + option.start()]
    else:
        name = re.split(r'\s*[-–]?\s*\b(?:DIRECT|REGULAR|STANDARD|INSTITUTIONAL|ECO)\s+(?:PLAN|GROWTH|IDCW)\b', name, flags=re.I)[0]
        name = name.strip(' -') + ' Fund'
    return re.sub(r"\s+", " ", name).strip(" -")


def canonical_key(name: str) -> str:
    key = clean_display_name(name).upper()
    replacements = {
        "MIDCAP": "MID CAP",
        "SMALLCAP": "SMALL CAP",
        "LARGECAP": "LARGE CAP",
        "FLEXICAP": "FLEXI CAP",
        "MULTICAP": "MULTI CAP",
        "TAXSAVER": "TAX SAVER",
        " AND ": " & ",
    }
    for old, new in replacements.items():
        key = key.replace(old, new)
    key = re.sub(r"[^A-Z0-9]+", " ", key)
    return re.sub(r"\s+", " ", key).strip()


def match_key(amc: str, name: str) -> tuple[str, str]:
    def normalize(value: str) -> str:
        text = value.lower().replace("&", " and ")
        text = re.sub(r"\bmidcap\b", "mid cap", text)
        text = re.sub(r"\bsmallcap\b", "small cap", text)
        text = re.sub(r"[^a-z0-9]+", " ", text)
        return re.sub(r"\s+", " ", text).strip()

    return normalize(amc), normalize(canonical_key(name))


def _verified_index(funds: Sequence[Mapping[str, object]]) -> dict[tuple[str, str], Mapping[str, object]]:
    index: dict[tuple[str, str], Mapping[str, object]] = {}
    for fund in funds:
        if fund.get("status") != "verified":
            continue
        amc = str(fund["amc"])
        names = [str(fund["name"]), *[str(alias) for alias in fund.get("aliases", [])]]
        for name in names:
            key = match_key(amc, name)
            existing = index.get(key)
            if existing is not None and existing["id"] != fund["id"]:
                raise ValueError(f"Ambiguous verified fund alias: {amc} / {name}")
            index[key] = fund
    return index


def normalize_additional_exposure(raw: Mapping[str, object]) -> dict[str, object]:
    """Normalize the bounded AMC research-agent exchange format."""

    required = ("name", "amc", "category", "asOf", *CAP_BUCKETS, "sourceUrl")
    missing = [field for field in required if raw.get(field) in (None, "")]
    if missing:
        raise DataValidationError(
            f"Additional exposure for {raw.get('name', '<unnamed>')} is missing {missing}"
        )
    split = {bucket: round(float(raw[bucket]), 6) for bucket in CAP_BUCKETS}
    total = round(sum(split.values()), 6)
    if abs(total - 100.0) > 0.01:
        raise DataValidationError(
            f"Additional exposure for {raw['name']} totals {total}, not 100"
        )
    source_hash = str(raw.get("sourceHash") or raw.get("sourceSha256") or "")
    if source_hash.startswith("sha256:"):
        source_hash = source_hash.removeprefix("sha256:")
    if source_hash and not re.fullmatch(r"[a-fA-F0-9]{64}", source_hash):
        raise DataValidationError(f"Invalid source hash for {raw['name']}")
    source: dict[str, object] = {
        "title": f"{raw['amc']} official disclosure",
        "url": raw["sourceUrl"],
    }
    if source_hash:
        source["sha256"] = source_hash.lower()

    original_status = str(raw.get("status", ""))
    if not original_status.startswith("verified"):
        raise DataValidationError(
            f"Additional exposure for {raw['name']} is not verified: {original_status}"
        )
    return {
        "id": f"{slugify(str(raw['amc']))}--{slugify(str(raw['name']))}",
        "name": raw["name"],
        "amc": raw["amc"],
        "category": raw["category"],
        "asOf": raw["asOf"],
        **split,
        "total": total,
        "source": source,
        "status": "verified",
        "verificationStatus": original_status,
        "aliases": list(raw.get("aliases", [])),
        "method": raw.get("method", ""),
        "notes": raw.get("notes", ""),
    }


def merge_verified_funds(
    base_funds: Sequence[Mapping[str, object]],
    additional_funds: Sequence[Mapping[str, object]],
) -> tuple[list[Mapping[str, object]], int]:
    """Append only genuinely new verified schemes; preserve the audited seed on duplicates."""

    result = list(base_funds)
    index = _verified_index(result)
    added = 0
    for raw in additional_funds:
        fund = normalize_additional_exposure(raw)
        names = [str(fund["name"]), *[str(alias) for alias in fund.get("aliases", [])]]
        if any(match_key(str(fund["amc"]), name) in index for name in names):
            continue
        result.append(fund)
        added += 1
        for name in names:
            index[match_key(str(fund["amc"]), name)] = fund
    return result, added


def _ranking_fields(scheme: Mapping[str, object], *, in_top_100: bool) -> dict[str, object]:
    return {
        "isTop100": in_top_100 and int(scheme.get("rank", 9999)) <= 100,
        "isRanked": in_top_100 and int(scheme.get("rank", 9999)) <= 500,
        "isPriorityUniverse": bool(scheme.get("isPriorityUniverse", False)),
        "amcRank": scheme.get("amcRank"),
        "rankWithinAmc": scheme.get("rankWithinAmc"),
        "rank": scheme.get("rank") if in_top_100 else None,
        "aumRank": scheme.get("rank") if in_top_100 else None,
        "aumCrore": scheme.get("aaumCrore") if in_top_100 else None,
        "representativeAmfiCode": scheme.get("representativeAmfiCode") if in_top_100 else None,
        "amfiCodes": list(scheme.get("amfiCodes", [])) if in_top_100 else [],
        "sourceCategories": list(scheme.get("sourceCategories", [])) if in_top_100 else [],
        "rankingAsOf": scheme.get("asOfPeriod") if in_top_100 else None,
        "rankingPeriodEndDate": scheme.get("periodEndDate") if in_top_100 else None,
        "rankingSource": (
            {
                "title": "AMFI scheme-wise quarterly AAUM",
                "url": scheme.get("sourceUrl", ""),
            }
            if in_top_100
            else None
        ),
        "rankingAggregationStatus": scheme.get("aggregationStatus") if in_top_100 else None,
    }


def _pending_record(scheme: Mapping[str, object]) -> dict[str, object]:
    return {
        "id": scheme["id"],
        "name": scheme["name"],
        "amc": scheme["amc"],
        "category": scheme["category"],
        "asOf": None,
        **{bucket: None for bucket in CAP_BUCKETS},
        "total": None,
        "source": None,
        "status": "pending",
        "aliases": list(scheme.get("aliases", [])),
        "method": None,
        "notes": "Holdings look-through is pending; rank and AUM are available.",
        **_ranking_fields(scheme, in_top_100=True),
    }


def _verified_record(
    verified: Mapping[str, object], scheme: Mapping[str, object] | None
) -> dict[str, object]:
    record = dict(verified)
    if scheme is not None:
        record["id"] = scheme["id"]
        record["category"] = scheme["category"]
        aliases = {
            *[str(alias) for alias in verified.get("aliases", [])],
            *[str(alias) for alias in scheme.get("aliases", [])],
        }
        if verified["name"] != scheme["name"]:
            aliases.add(str(verified["name"]))
        record["name"] = scheme["name"]
        record["aliases"] = sorted(aliases)
        record.update(_ranking_fields(scheme, in_top_100=True))
    else:
        record.update(_ranking_fields({}, in_top_100=False))
    return record


def merge_catalogs(
    universe: Mapping[str, object],
    exposure_catalog: Mapping[str, object],
    *,
    generated_at: str | None = None,
    universe_file: Path | None = None,
) -> dict[str, object]:
    schemes = list(universe.get("schemes", []))
    if not schemes:
        raise ValueError("Ranked universe is empty")
    ranks = [int(scheme["rank"]) for scheme in schemes]
    if len(set(ranks)) != len(ranks) or min(ranks)<1:
        raise ValueError("Universe ranks must be positive and unique")
    if sorted(r for r in ranks if r <= 500) != list(range(1,min(500,len(schemes))+1)):
        raise ValueError("Top-500 ranks must be contiguous")

    verified_funds = [
        fund for fund in exposure_catalog.get("funds", []) if fund.get("status") == "verified"
    ]
    index = _verified_index(verified_funds)
    matched_ids: set[str] = set()
    merged: list[dict[str, object]] = []

    for scheme in sorted(schemes, key=lambda item: int(item["rank"])):
        candidate_names = [
            str(scheme["name"]),
            *[str(alias) for alias in scheme.get("aliases", [])],
        ]
        candidates = {
            str(candidate["id"]): candidate
            for name in candidate_names
            if (candidate := index.get(match_key(str(scheme["amc"]), name))) is not None
        }
        if len(candidates) > 1:
            raise ValueError(f"Ambiguous verified match for ranked scheme {scheme['name']}")
        verified = next(iter(candidates.values()), None)
        if verified:
            if str(verified["id"]) in matched_ids:
                raise ValueError(
                    f"Verified scheme {verified['name']} matched more than one ranked scheme"
                )
            matched_ids.add(str(verified["id"]))
            merged.append(_verified_record(verified, scheme))
        else:
            merged.append(_pending_record(scheme))

    # Keep verified long-tail schemes available even when they are not top 100 by AAUM.
    for verified in sorted(
        verified_funds, key=lambda item: (str(item["amc"]), str(item["name"]))
    ):
        if str(verified["id"]) not in matched_ids:
            merged.append(_verified_record(verified, None))

    statuses = Counter(str(record["status"]) for record in merged)
    verified_dates = sorted({str(record["asOf"]) for record in merged if record["asOf"]})
    ranking_as_of = str(universe.get("asOf", {}).get("period", ""))
    holdings_as_of = verified_dates[-1] if len(verified_dates) == 1 else None
    amcs = sorted({str(record["amc"]) for record in merged})
    metadata = {
        "universeCount": len(schemes),
        "top500Count": sum(r <= 500 for r in ranks),
        "priorityCount": sum(bool(r.get('isPriorityUniverse')) for r in schemes),
        "recordCount": len(merged),
        "verifiedCount": statuses["verified"],
        "pendingCount": statuses["pending"],
        "verifiedInUniverseCount": len(matched_ids),
        "verifiedOutsideUniverseCount": statuses["verified"] - len(matched_ids),
        "rankingAsOf": ranking_as_of,
        "holdingsAsOf": holdings_as_of,
        "holdingsAsOfRange": {
            "earliest": verified_dates[0] if verified_dates else None,
            "latest": verified_dates[-1] if verified_dates else None,
        },
    }

    universe_provenance: dict[str, object] = {
        "source": universe.get("sources", {}),
        "coverage": universe.get("coverage", {}),
    }
    if universe_file:
        universe_provenance.update(
            {"fileName": universe_file.name, "sha256": sha256_file(universe_file)}
        )

    return {
        "$schema": "/data/fund-exposures.schema.json",
        "schemaVersion": SCHEMA_VERSION,
        "catalogId": "india-mutual-fund-market-cap-lookthrough",
        "generatedAt": generated_at
        or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "metadata": metadata,
        "coverage": {
            "includedSchemes": len(merged),
            "includedAmcs": len(amcs),
            "amcs": amcs,
            "universeCount": len(schemes),
            "verifiedCount": statuses["verified"],
            "pendingCount": statuses["pending"],
            "earliestAsOf": verified_dates[0] if verified_dates else None,
            "latestAsOf": verified_dates[-1] if verified_dates else None,
            "statusCounts": dict(sorted(statuses.items())),
        },
        "methodology": exposure_catalog.get("methodology", {}),
        "provenance": {
            "exposures": exposure_catalog.get("provenance", {}),
            "universe": universe_provenance,
        },
        "funds": merged,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--universe", type=Path, required=True)
    parser.add_argument("--exposures", type=Path, required=True)
    parser.add_argument("--additional-exposures", type=Path, action="append", default=[])
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--generated-at")
    args = parser.parse_args(argv)

    universe = json.loads(args.universe.read_text(encoding="utf-8"))
    exposures = json.loads(args.exposures.read_text(encoding="utf-8"))
    additional_records: list[Mapping[str, object]] = []
    for path in args.additional_exposures:
        loaded = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(loaded, list):
            raise DataValidationError(f"Additional exposure file must contain an array: {path}")
        additional_records.extend(loaded)
    exposures["funds"], added = merge_verified_funds(
        exposures.get("funds", []), additional_records
    )
    catalog = merge_catalogs(
        universe,
        exposures,
        generated_at=args.generated_at,
        universe_file=args.universe,
    )
    write_catalog(catalog, args.output)
    metadata = catalog["metadata"]
    print(
        f"Wrote {metadata['recordCount']} searchable schemes: "
        f"{metadata['universeCount']} ranked, {metadata['verifiedCount']} verified, "
        f"{metadata['pendingCount']} pending; {added} new verified records merged"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
