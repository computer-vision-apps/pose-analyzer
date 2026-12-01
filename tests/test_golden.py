import json

from tools.golden import GOLDEN, generate


def test_reference_matches_frozen_cases():
    assert generate() == json.loads(GOLDEN.read_text())
