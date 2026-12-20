# Pre-commit hooks

The repository ships a `.pre-commit-config.yaml` that runs formatting and
linting checks automatically before each `git commit`. This catches issues
locally rather than in CI.

## Installed hooks

The config uses two hook sources.

### pre-commit-hooks (rev v4.6.0)

Standard file-hygiene checks from the [pre-commit/pre-commit-hooks](https://github.com/pre-commit/pre-commit-hooks) repository:

| Hook | What it checks |
|------|----------------|
| `trailing-whitespace` | Removes trailing whitespace from every line |
| `end-of-file-fixer` | Ensures every file ends with a single newline |
| `check-yaml` | Validates YAML syntax (`.github/workflows/`, `.pre-commit-config.yaml`) |
| `check-toml` | Validates TOML syntax (`Cargo.toml`, `rust-toolchain.toml`) |
| `check-merge-conflict` | Rejects files that still contain `<<<<<<<` merge markers |
| `check-added-large-files` | Rejects files larger than 100 KB (`--maxkb=100`) |

### Local hooks (Rust quality gates)

Two local hooks run the same checks that CI enforces, so formatting and lint
issues are caught before the commit reaches the remote:

| Hook | Command | Trigger |
|------|---------|---------|
| `cargo-fmt` | `cargo fmt --all -- --check` | Any staged `.rs` file |
| `cargo-clippy` | `cargo clippy --workspace --all-targets -- -D warnings` | Any staged `.rs` file |

Both hooks pass `pass_filenames: false`, so they always check the entire
workspace, not just the staged files.

## Installation

Pre-commit requires Python 3.7+. Install it with pip:

```bash
pip install pre-commit
```

Then install the hooks into the repository's `.git/hooks/` directory:

```bash
pre-commit install
```

After this, every `git commit` automatically runs all configured hooks against
the staged files.

## Running all hooks manually

To run every hook against all files in the repository (useful before opening a
pull request):

```bash
pre-commit run --all-files
```

To run a single hook:

```bash
pre-commit run trailing-whitespace --all-files
pre-commit run cargo-fmt --all-files
```

## Updating hook revisions

To update `pre-commit-hooks` and other hooks to their latest tagged revisions:

```bash
pre-commit autoupdate
```

Review the resulting diff in `.pre-commit-config.yaml` before committing, since
hook updates can introduce new checks.

## Skipping hooks (not recommended)

If you need to commit without running hooks in exceptional circumstances:

```bash
git commit --no-verify
```

Do not use this as a habit. CI enforces the same `cargo fmt` and `cargo clippy`
checks and will reject the PR if they fail.

## Relationship to CI

The pre-commit hooks mirror the CI steps in `.github/workflows/ci.yml`:

| Local hook | CI step |
|------------|---------|
| `cargo-fmt` | `cargo fmt --all -- --check` |
| `cargo-clippy` | `cargo clippy --workspace --all-targets -- -D warnings` |

Running `pre-commit run --all-files` locally before pushing will catch the same
issues that CI catches, saving a round-trip.
