"""Side-by-side browser and native evidence uses synthetic views, so no media or model is needed."""

import pytest

from backend.sidebyside import compare, coverage, divergence, from_browser, from_native, overlap, sampling, table


def windows(*spans):
    return [{"start_ms": a, "end_ms": b, "reason": reason} for a, b, reason in spans]


def test_coverage_is_the_share_of_the_clip_per_reason():
    result = coverage(windows((0, 100, "assessable"), (100, 300, "missing_joints")), 300)
    assert result == {"assessable": 0.3333, "missing_joints": 0.6667}
    assert coverage([], 300) == {}


def test_sampling_reports_rate_gaps_and_count():
    assert sampling([0, 100, 200, 500]) == {"samples": 4, "median_interval_ms": 100, "max_gap_ms": 300, "rate_hz": 6.0}
    assert sampling([40]) == {"samples": 1, "median_interval_ms": None, "max_gap_ms": None, "rate_hz": None}
    assert sampling([])["samples"] == 0


def test_overlap_of_tracked_time():
    first = windows((0, 1000, "assessable"), (1000, 2000, "missing_joints"))
    second = windows((500, 1500, "assessable"))
    assert overlap(first, second) == {"overlap_ms": 500, "union_ms": 1500, "iou": 0.3333}
    assert overlap([], []) == {"overlap_ms": 0, "union_ms": 0, "iou": None}


def test_divergence_finds_the_first_different_transition():
    same = [{"ms": 100, "state": "up"}, {"ms": 900, "state": "descending"}]
    assert divergence(same, [{"ms": 140, "state": "up"}, {"ms": 950, "state": "descending"}]) == {
        "browser": 2, "native": 2, "same_sequence": True, "first_difference": None}
    other = divergence(same, [{"ms": 100, "state": "up"}])
    assert other["same_sequence"] is False
    assert other["first_difference"] == {"index": 1, "browser": [900, "descending"], "native": None}


def browser_capture(**over):
    setting = {"duration_ms": 1000, "rep_count": 0, "assessable_ms": 0, "reps": [], "transitions": [],
               "quality_windows": windows((0, 1000, "missing_joints"))}
    return {"sha256": "ab" * 32, "frames": [{"ms": 0}, {"ms": 66}, {"ms": 133}],
            "settings": {"default": {**setting, **over}}}


def native_result(**over):
    base = {"duration_ms": 1000, "rep_count": 0, "assessable_ms": 700, "reps": [], "transitions": [],
            "samples": [{"ms": 0}, {"ms": 100}], "quality_windows": windows((0, 700, "assessable"), (700, 1000, "frontal_view")),
            "media": {"decoded_frames": 25, "sampled_frames": 2}}
    return {**base, **over}


def test_views_derive_count_status_when_a_capture_predates_it():
    assert from_browser(browser_capture())["count_status"] == "unassessable"
    assert from_browser(browser_capture(assessable_ms=500,
                        quality_windows=windows((0, 500, "assessable"), (500, 1000, "missing_joints"))))[
                            "count_status"] == "unassessable"
    assert from_native(native_result())["count_status"] == "partial"
    assert from_browser(browser_capture(count_status="counted"))["count_status"] == "unassessable"


def test_compare_puts_both_paths_in_one_row_and_names_the_disagreement():
    row = compare("clip-a", from_browser(browser_capture()), from_native(native_result()))
    assert row["clip"] == "clip-a"
    assert row["browser"]["count_status"] == "unassessable" and row["native"]["count_status"] == "partial"
    assert row["browser"]["coverage"] == {"missing_joints": 1.0}
    assert row["native"]["coverage"] == {"assessable": 0.7, "frontal_view": 0.3}
    assert row["tracked_overlap"] == {"overlap_ms": 0, "union_ms": 700, "iou": 0.0}
    assert row["agree_on_count_status"] is False and row["agree_on_rep_count"] is True
    assert row["browser"]["sampling"]["samples"] == 3 and row["native"]["sampling"]["samples"] == 2


def test_table_lists_each_clip_and_both_paths():
    text = table([compare("clip-a", from_browser(browser_capture()), from_native(native_result()))])
    lines = text.splitlines()
    assert lines[0].startswith("| Clip | Path |") and lines[1].startswith("| --- |")
    assert "| clip-a | Browser |" in text and "| clip-a | Native |" in text
    assert "Not assessable" in text and "0 observed | assessable 70%" in text


def test_small_container_rounding_differences_are_accepted():
    row = compare("x", from_browser(browser_capture(duration_ms=1040)), from_native(native_result()))
    assert row["duration_ms"] == {"browser": 1040, "native": 1000}


def test_rejects_unmatched_clip_lengths():
    with pytest.raises(ValueError, match="same clip"):
        compare("x", from_browser(browser_capture(duration_ms=700)), from_native(native_result()))


def test_command_line_compares_a_capture_with_the_native_result(tmp_path, monkeypatch, capsys):
    import asyncio
    import json
    import shutil
    from hashlib import sha256
    from pathlib import Path

    from backend import sidebyside

    clip = tmp_path / "squat.mp4"
    shutil.copy(Path(__file__).resolve().parents[1] / "fixtures" / "blank.mp4", clip)
    captures = tmp_path / "captures"
    captures.mkdir()
    capture = {**browser_capture(), "clip_id": "squat"}
    (captures / (sha256(clip.read_bytes()).hexdigest() + ".json")).write_text(json.dumps(capture), encoding="utf-8")

    async def fake_run_video(data, smoothing):
        return native_result()

    monkeypatch.setattr(sidebyside, "run_video", fake_run_video)
    report = tmp_path / "report.md"
    args = ["sidebyside", str(clip), "--browser-dir", str(captures), "--markdown", str(report)]
    monkeypatch.setattr("sys.argv", args)
    sidebyside.main()
    printed = json.loads(capsys.readouterr().out)
    assert printed[0]["clip"] == "squat" and printed[0]["agree_on_count_status"] is False
    assert "| squat | Browser |" in report.read_text(encoding="utf-8")
    del asyncio
    monkeypatch.setattr("sys.argv", args)
    with pytest.raises(SystemExit) as stop:
        sidebyside.main()
    assert stop.value.code == 1 and "Side-by-side error" in capsys.readouterr().err
