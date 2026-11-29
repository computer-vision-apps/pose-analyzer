import unittest

from backend.evaluate import latency, synthetic


class EvaluationTests(unittest.TestCase):
    def test_latency_and_unmatched_completions(self):
        self.assertEqual(latency([100, 2020, 7050], [2000, 5000, 7000]), {
            "signed_ms": [20, 50], "matched": 2, "missed": 1, "extra": 1,
        })
        self.assertIsNone(latency([2000], None)["missed"])

    def test_synthetic_evidence_stays_explicit(self):
        output = synthetic()
        self.assertFalse(output["independent_human_labels"])
        self.assertEqual(output, synthetic())
        self.assertEqual(output["settings"]["ema"]["results"][0]["assessable_ms"], 5100)
