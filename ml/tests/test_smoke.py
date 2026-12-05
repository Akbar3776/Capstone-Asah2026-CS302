import ml


def test_repo_root_points_to_project() -> None:
    assert ml.REPO_ROOT.is_dir()
    assert (ml.REPO_ROOT / "contracts" / "domain.md").is_file()
