#!/usr/bin/env bash
set -euo pipefail

# Uploads one or more local image/video files directly to signed Worker upload
# URLs (from `create_upload_urls`) in parallel and prints JSON ready to pass
# straight into `send_message`'s `attachment_tokens` parameter.
#
# Usage:
#   upload.sh <file1> <upload_url1> [<file2> <upload_url2> ...]

if [ "$#" -lt 2 ] || [ $(( $# % 2 )) -ne 0 ]; then
  echo "Usage: $0 <file1> <upload_url1> [<file2> <upload_url2> ...]" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

pids=()
idx=0

while [ "$#" -gt 0 ]; do
  file_path="$1"
  upload_url="$2"
  shift 2

  if [ ! -f "$file_path" ]; then
    echo "Error: file not found: $file_path" >&2
    exit 1
  fi

  out_file="$TMP_DIR/${idx}.json"
  err_file="$TMP_DIR/${idx}.err"

  (
    if ! curl -sfS -X PUT --data-binary @"$file_path" "$upload_url" > "$out_file" 2> "$err_file"; then
      echo "Error uploading $file_path:" >&2
      cat "$err_file" >&2 || true
      cat "$out_file" >&2 || true
      exit 1
    fi
  ) &
  pids+=("$!")
  idx=$((idx + 1))
done

failed=0
for pid in "${pids[@]}"; do
  if ! wait "$pid"; then
    failed=1
  fi
done

if [ "$failed" -ne 0 ]; then
  exit 1
fi

node -e '
const fs = require("fs");
const path = require("path");
const dir = process.argv[1];
const files = fs.readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort((a, b) => Number(a.split(".")[0]) - Number(b.split(".")[0]));
const tokens = files.map((f) => {
  const data = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  if (!data.attachmentUploadToken) {
    throw new Error("Missing attachmentUploadToken in response: " + JSON.stringify(data));
  }
  return { filename: data.filename, token: data.attachmentUploadToken };
});
console.log(JSON.stringify(tokens));
' "$TMP_DIR"
