"""Replace the Event staff browse-tile image at its existing Cloudflare R2 key.

Run from the VsolveHub repo root after setting R2_ACCOUNT_ID,
R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY in the environment.
"""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMAGE = ROOT / "images" / "Service Cover" / "Renovation_toolkit_service_icon_…_202608271407.jpeg"
KEY = "Images/Service Cover/Renovation_toolkit_service_icon_…_202608271407.jpeg"


def main() -> None:
    account_id = os.environ.get("R2_ACCOUNT_ID", "").strip()
    access_key = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
    secret_key = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    bucket = os.environ.get("R2_BUCKET", "vsolvehub").strip()
    if not all((account_id, access_key, secret_key)):
        raise SystemExit("Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY first.")
    if not IMAGE.is_file():
        raise SystemExit(f"Local icon not found: {IMAGE}")

    import boto3
    from botocore.config import Config

    client = boto3.client(
        "s3",
        endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="auto",
        config=Config(signature_version="s3v4"),
    )
    client.put_object(
        Bucket=bucket,
        Key=KEY,
        Body=IMAGE.read_bytes(),
        ContentType="image/jpeg",
        CacheControl="public, max-age=31536000, immutable",
    )
    print(f"Uploaded {IMAGE.name} to s3://{bucket}/{KEY}")


if __name__ == "__main__":
    main()
