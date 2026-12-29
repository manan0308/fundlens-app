import json
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from mf_exposure_pipeline import (  # noqa: E402
    CAP_BUCKETS,
    DataValidationError,
    aggregate_holdings,
    build_catalog,
    load_classification,
    load_csv,
    write_catalog,
)
from merge_fund_universe import canonical_key, merge_verified_funds  # noqa: E402


FIXTURES = ROOT / "tests" / "fixtures"


class ExposurePipelineTests(unittest.TestCase):
    def test_plan_options_collapse_without_destroying_growth_fund_names(self):
        pairs=[
            ('JM Flexi Cap Fund (Regular) - Growth option','JM Flexi Cap Fund (Direct) - IDCW'),
            ('Motilal Oswal Large Cap Regular Plan Growth','Motilal Oswal Large Cap Fund - Direct Growth'),
            ('BANK OF INDIA ELSS Tax Saver ECO Plan Growth','Bank of India ELSS Tax Saver Fund'),
            ('Kotak Flexi Cap Fund - Payout of Income Distribution cum capital withdrawal option','Kotak Flexi Cap Fund'),
            ('Sundaram Large Cap FundDirect Plan','Sundaram Large Cap Fund'),
            ('Edelweiss Large Cap Fund Plan B','Edelweiss Large Cap Fund'),
        ]
        for a,b in pairs: self.assertEqual(canonical_key(a),canonical_key(b),(a,b))
        self.assertIn('GROWTH MID CAP',canonical_key('Nippon India Growth Mid Cap Fund'))

    def test_classifies_by_isin_and_keeps_foreign_separate(self):
        classification = load_classification(FIXTURES / "amfi-classification.csv")
        funds = aggregate_holdings(
            load_csv(FIXTURES / "normalized-holdings.csv"), classification
        )
        self.assertEqual(len(funds), 1)
        fund = funds[0]
        self.assertEqual(fund["large"], 12.5)
        self.assertEqual(fund["mid"], 7.25)
        self.assertEqual(fund["small"], 72.0)
        self.assertEqual(fund["international"], 3.0)
        self.assertAlmostEqual(fund["other"], 5.25)
        self.assertEqual(fund["total"], 100.0)
        self.assertEqual(fund["status"], "verified")

    def test_rejects_materially_incomplete_scheme(self):
        rows = load_csv(FIXTURES / "normalized-holdings.csv")[:-1]
        classification = load_classification(FIXTURES / "amfi-classification.csv")
        with self.assertRaisesRegex(DataValidationError, "outside .* tolerance"):
            aggregate_holdings(rows, classification)

    def test_catalog_is_compact_and_serializable(self):
        classification = load_classification(FIXTURES / "amfi-classification.csv")
        funds = aggregate_holdings(
            load_csv(FIXTURES / "normalized-holdings.csv"), classification
        )
        catalog = build_catalog(funds, generated_at="2026-09-05T00:00:00+00:00")
        self.assertEqual(catalog["schemaVersion"], "1.0.0")
        self.assertEqual(catalog["coverage"]["includedSchemes"], 1)
        self.assertEqual(catalog["coverage"]["includedAmcs"], 1)
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "fund-exposures.json"
            write_catalog(catalog, destination)
            loaded = json.loads(destination.read_text(encoding="utf-8"))
        self.assertEqual(loaded["funds"][0]["id"], "test-small")

    def test_additional_verified_exposure_is_normalized_and_deduplicated(self):
        raw = {
            "name": "New Fund",
            "aliases": ["New Fund Direct"],
            "amc": "New Mutual Fund",
            "category": "Large Cap Fund",
            "aumRank": 10,
            "asOf": "2026-07-31",
            "large": 80,
            "mid": 10,
            "small": 5,
            "other": 5,
            "international": 0,
            "sourceUrl": "https://example.com/new.xlsx",
            "sourceHash": "sha256:" + "b" * 64,
            "method": "Official holdings mapped by ISIN",
            "status": "verified_official_amc_portfolio_amfi_cap_map",
            "notes": "",
        }
        combined, added = merge_verified_funds([], [raw, raw])
        self.assertEqual(added, 1)
        self.assertEqual(len(combined), 1)
        self.assertEqual(combined[0]["status"], "verified")
        self.assertEqual(combined[0]["source"]["sha256"], "b" * 64)
        self.assertEqual(combined[0]["total"], 100)

if __name__ == "__main__":
    unittest.main()
