"""Label origin, blind annotation import and reviewer agreement. All labels here are synthetic test data."""

import json
import shutil
from pathlib import Path

import pytest
from pydantic import ValidationError

from backend.evaluate import Clip, agreement, clip_data, grouped, load_manifest, outcome
from tools.import_annotations import import_marks

HEADER = "id,file,view,speed,clothing,lighting,source_and_rights,completion_seconds"
ROOT = Path(__file__).resolve().parents[1]


def clip_fields(**over):
    base = {
        "id": "c1", "path": "clips/c1.mp4", "sha256": "a" * 64, "source_and_rights": "synthetic", "scenario": "side",
        "reviewer_code": "r1", "reviewer_blinded": True, "label_origin": "independent_human", "count": 0,
    }
    return {**base, **over}


def test_label_origin_is_required_and_constrained_by_blinding():
    Clip.model_validate(clip_fields())
    with pytest.raises(ValidationError):
        Clip.model_validate({k: v for k, v in clip_fields().items() if k != "label_origin"})
    with pytest.raises(ValidationError):
        Clip.model_validate(clip_fields(label_origin="guess"))
    with pytest.raises(ValidationError, match="independent_human"):
        Clip.model_validate(clip_fields(reviewer_blinded=False))
    with pytest.raises(ValidationError, match="program_derived"):
        Clip.model_validate(clip_fields(label_origin="program_derived", reviewer_blinded=True))
    Clip.model_validate(clip_fields(label_origin="program_derived", reviewer_blinded=False))
    Clip.model_validate(clip_fields(label_origin="author_draft", reviewer_blinded=False))


def test_headline_numbers_use_independent_human_labels_only():
    good = outcome({"duration_ms": 100, "assessable_ms": 80, "reps": [{"end_ms": 50}], "rep_count": 1}, 1, [50])
    bad = outcome({"duration_ms": 100, "assessable_ms": 80, "reps": [], "rep_count": 0}, 4, [10, 20, 30, 40])
    conditions = {"view": "side", "speed": "slow", "lighting": "bright", "clothing": "loose"}
    rows = [{**good, **conditions, "label_origin": "independent_human"},
            {**bad, **conditions, "label_origin": "author_draft"},
            {**bad, **conditions, "label_origin": "program_derived"}]
    result = grouped(rows)
    assert result["overall"]["clips"] == 1 and result["overall"]["rep_count_mae"] == 0
    assert result["overall"]["precision"] == 1 and result["overall"]["recall"] == 1 and result["overall"]["f1"] == 1
    assert result["by_label_origin"]["author_draft"]["rep_count_mae"] == 4
    assert set(result["by_label_origin"]) == {"independent_human", "author_draft", "program_derived"}
    assert result["by"]["view"]["side"]["clips"] == 1


def test_event_scores_are_undefined_without_events():
    empty = outcome({"duration_ms": 100, "assessable_ms": 80, "reps": [], "rep_count": 0}, 0, [])
    assert (empty["precision"], empty["recall"], empty["f1"]) == (None, None, None)
    none = outcome({"duration_ms": 100, "assessable_ms": 80, "reps": [], "rep_count": 0}, 2, None)
    assert (none["precision"], none["recall"], none["f1"]) == (None, None, None)
    miss = outcome({"duration_ms": 100, "assessable_ms": 80, "reps": [], "rep_count": 0}, 2, [10, 40])
    assert (miss["precision"], miss["recall"], miss["f1"]) == (None, 0, None)
    extra = outcome({"duration_ms": 9000, "assessable_ms": 80, "reps": [{"end_ms": 5000}], "rep_count": 1}, 1, [10])
    assert (extra["precision"], extra["recall"], extra["f1"]) == (0, 0, 0)


@pytest.fixture
def workspace(tmp_path):
    (tmp_path / "clips").mkdir()
    shutil.copy(ROOT / "fixtures" / "blank.mp4", tmp_path / "clips" / "a.mp4")
    return tmp_path


def write_csv(folder: Path, *rows: str) -> Path:
    path = folder / "marks.csv"
    path.write_text("\n".join([HEADER, *rows]) + "\n", encoding="utf-8")
    return path


def run_import(folder: Path, *rows: str, origin="independent_human", blinded=True):
    return import_marks(write_csv(folder, *rows), folder / "labels.json", reviewer_code="r1", origin=origin,
                        blinded=blinded)


def test_import_writes_a_manifest_the_evaluator_accepts(workspace):
    manifest = run_import(workspace, "a,clips/a.mp4,side,slow,loose,bright,synthetic test data,1.25;3.5")
    saved = json.loads((workspace / "labels.json").read_text())
    assert saved == manifest
    clip = load_manifest(workspace / "labels.json").clips[0]
    assert (clip.count, clip.completion_ms, clip.label_origin) == (2, [1250, 3500], "independent_human")
    assert clip_data(clip, workspace.resolve())


def test_import_accepts_a_clip_with_no_completed_reps(workspace):
    run_import(workspace, "a,clips/a.mp4,side,slow,loose,bright,synthetic test data,")
    clip = load_manifest(workspace / "labels.json").clips[0]
    assert clip.count == 0 and clip.completion_ms == []


@pytest.mark.parametrize("row,message", [
    ("a,clips/a.mp4,side,slow,loose,bright,synthetic,3;1", "increasing"),
    ("a,clips/a.mp4,side,slow,loose,bright,synthetic,-1", "negative|increasing"),
    ("a,clips/a.mp4,side,slow,loose,bright,synthetic,abc", "number"),
    ("a,../a.mp4,side,slow,loose,bright,synthetic,1", "inside"),
    ("a,clips/missing.mp4,side,slow,loose,bright,synthetic,1", "regular"),
])
def test_import_rejects_bad_rows(workspace, row, message):
    with pytest.raises(ValueError, match=message):
        run_import(workspace, row)
    assert not (workspace / "labels.json").exists()


def test_import_requires_blinding_for_human_labels_and_a_new_output(workspace):
    with pytest.raises(ValueError, match="blinded"):
        run_import(workspace, "a,clips/a.mp4,side,slow,loose,bright,synthetic,1", blinded=False)
    run_import(workspace, "a,clips/a.mp4,side,slow,loose,bright,synthetic,1", origin="author_draft", blinded=False)
    with pytest.raises(ValueError, match="new"):
        run_import(workspace, "a,clips/a.mp4,side,slow,loose,bright,synthetic,1", origin="author_draft", blinded=False)


def test_import_rejects_unexpected_columns(workspace):
    path = workspace / "marks.csv"
    path.write_text("id,file,estimate\na,clips/a.mp4,3\n", encoding="utf-8")
    with pytest.raises(ValueError, match="columns"):
        import_marks(path, workspace / "labels.json", reviewer_code="r1", origin="independent_human", blinded=True)


def manifest_for(code: str, marks: list[int]) -> dict:
    clip = clip_fields(sha256="b" * 64, reviewer_code=code, count=len(marks), completion_ms=marks)
    return {"schema_version": 1, "clips": [clip]}


def test_agreement_compares_two_different_blinded_reviewers():
    result = agreement(manifest_for("r1", [1000, 3000, 5000]), manifest_for("r2", [1100, 3050, 9000]))
    assert result["reviewers"] == ["r1", "r2"]
    row = result["clips"][0]
    assert (row["count_a"], row["count_b"], row["matched"], row["only_a"], row["only_b"]) == (3, 3, 2, 1, 1)
    assert result["summary"] == {"clips": 1, "same_count": 1, "matched": 2, "only_a": 1, "only_b": 1, "f1": 0.6667}
    with pytest.raises(ValueError, match="different reviewers"):
        agreement(manifest_for("r1", [1000]), manifest_for("r1", [1000]))
    other = manifest_for("r2", [1000])
    other["clips"][0]["sha256"] = "c" * 64
    with pytest.raises(ValueError, match="share no clips"):
        agreement(manifest_for("r1", [1000]), other)
    solo = manifest_for("r2", [1000])
    solo["clips"][0]["label_origin"] = "author_draft"
    solo["clips"][0]["reviewer_blinded"] = False
    with pytest.raises(ValueError, match="independent human"):
        agreement(manifest_for("r1", [1000]), solo)
