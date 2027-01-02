"""Build reproducible Marketplace report archives without package dependencies."""

import argparse
import hashlib
import io
import json
from pathlib import Path
import zipfile

SOURCE = Path(__file__).resolve().parent
INPUT_FILES = ("manifest.json", "summary.json")
MAX_JSON_BYTES = 16 * 1024


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return result


def reject_constant(value):
    raise ValueError(f"Invalid JSON constant: {value}")


def build(personal=False, source_dir=SOURCE):
    files = {name: (source_dir / name).read_bytes() for name in INPUT_FILES}
    parsed = {}
    for name, data in files.items():
        if not 0 < len(data) <= MAX_JSON_BYTES:
            raise ValueError(f"{name} must contain 1 to {MAX_JSON_BYTES} bytes")
        value = json.loads(
            data.decode("utf-8"),
            object_pairs_hook=unique_object,
            parse_constant=reject_constant,
        )
        if not isinstance(value, dict):
            raise ValueError(f"{name} must contain a JSON object")
        parsed[name] = value

    if personal:
        manifest = parsed["manifest.json"]
        definition = parsed["summary.json"]
        manifest["id"] += "-personal"
        manifest["name"] += " (personal demo)"
        manifest["description"] = "Shows an estimate and tracking summary for the open task."
        manifest["permissions"] = ["getSelectedTask", "openDialog", "registerMenuEntry"]
        del manifest["ultraTasks"]["publicCapability"]
        manifest["ultraTasks"]["platforms"] = ["desktop"]
        source = (SOURCE / "personal.js").read_text(encoding="utf-8")
        files = {
            "manifest.json": (json.dumps(manifest, indent=2) + "\n").encode("utf-8"),
            "plugin.js": source.replace("__FOCUS_SNAPSHOT_DEFINITION__", json.dumps(definition)).encode("utf-8"),
        }

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in files.items():
            item = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            archive.writestr(item, data)
    return buffer.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--personal", action="store_true", help="Build the optional legacy API demo")
    parser.add_argument("--source", type=Path, default=SOURCE, help="Folder with the two JSON files")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    output = args.output or Path("dist") / ("personal" if args.personal else "public") / "plugin.zip"
    data = build(args.personal, args.source)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(data)
    print(f"{hashlib.sha256(data).hexdigest()}  {output}")


if __name__ == "__main__":
    main()
