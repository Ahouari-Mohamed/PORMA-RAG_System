import csv
import mimetypes
import argparse
from pathlib import Path
from datetime import datetime

import requests


# Configuration
API_URL = "http://localhost:8001/ingest"
DATA_DIR = Path.home() / "Desktop" / "data_courses"
PROJECT_DIR = Path(__file__).resolve().parent.parent
CSV_FILE = PROJECT_DIR / "ingestion_results.csv"

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".pptx"}


def load_submitted_files():
    """Load files that have already been submitted successfully."""
    submitted = set()

    if CSV_FILE.exists():
        with open(CSV_FILE, "r", newline="", encoding="utf-8") as f:
            reader = csv.DictReader(f)

            for row in reader:
                if row["status"] == "submitted":
                    submitted.add(row["relative_path"])

    return submitted


def save_result(relative_path, filename, course, job_id, status, error=""):
    """Save each upload result immediately."""
    file_exists = CSV_FILE.exists()

    with open(CSV_FILE, "a", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)

        if not file_exists:
            writer.writerow([
                "relative_path",
                "filename",
                "course",
                "job_id",
                "status",
                "error",
                "submitted_at"
            ])

        writer.writerow([
            relative_path,
            filename,
            course,
            job_id,
            status,
            error,
            datetime.now().isoformat(timespec="seconds")
        ])


def discover_files():
    """Find all supported documents inside module directories."""
    files = []

    for module_dir in sorted(DATA_DIR.iterdir()):
        if not module_dir.is_dir():
            continue

        for path in sorted(module_dir.rglob("*")):
            if path.is_file() and path.suffix.lower() in ALLOWED_EXTENSIONS:
                files.append((module_dir.name, path))

    return files


def upload_file(course, path):
    """Upload one document to the FastAPI ingestion endpoint."""
    mime_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"

    with open(path, "rb") as f:
        response = requests.post(
            API_URL,
            data={"course": course},
            files={"file": (path.name, f, mime_type)},
            timeout=120
        )

    response.raise_for_status()
    return response.json()["job_id"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--upload",
        action="store_true",
        help="Actually upload documents. Without this option, only preview."
    )
    args = parser.parse_args()

    if not DATA_DIR.is_dir():
        raise SystemExit(f"Data directory not found: {DATA_DIR}")

    files = discover_files()
    submitted = load_submitted_files()

    print(f"\nDocuments discovered: {len(files)}")

    pending = []

    for course, path in files:
        relative_path = str(path.relative_to(DATA_DIR))

        if relative_path in submitted:
            continue

        pending.append((course, path, relative_path))

    print(f"Already submitted: {len(submitted)}")
    print(f"Pending documents: {len(pending)}")

    if not args.upload:
        print("\nPREVIEW MODE — no files uploaded.\n")

        for course, path, _ in pending:
            print(f"[READY] {course} -> {path.name}")

        print("\nTo start uploading, run:")
        print("python3 scripts/batch_ingest.py --upload")
        return

    successful = 0
    failed = 0

    for index, (course, path, relative_path) in enumerate(pending, start=1):
        print(f"\n[{index}/{len(pending)}] Uploading: {path.name}")
        print(f"Module: {course}")

        try:
            job_id = upload_file(course, path)

            save_result(
                relative_path,
                path.name,
                course,
                job_id,
                "submitted"
            )

            successful += 1
            print(f"[SUBMITTED] Job ID: {job_id}")

        except Exception as e:
            failed += 1

            save_result(
                relative_path,
                path.name,
                course,
                "",
                "failed",
                str(e)
            )

            print(f"[FAILED] {e}")

    print("\n========== SUMMARY ==========")
    print(f"Successfully submitted: {successful}")
    print(f"Failed: {failed}")
    print(f"Results saved in: {CSV_FILE}")
    print("=============================")


if __name__ == "__main__":
    main()

