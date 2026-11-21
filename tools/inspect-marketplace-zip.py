"""Inspect a public Marketplace ZIP without extracting or running its contents."""

import hashlib
import io
import json
import stat
import struct
import sys
import zipfile
import zlib

MAX_ZIP_BYTES = 10 * 1024 * 1024
MAX_MEMBER_BYTES = 16 * 1024
REQUIRED_FILES = {"manifest.json", "summary.json"}
END_RECORD = struct.Struct("<I4H2IH")
LOCAL_HEADER = struct.Struct("<I5H3I2H")


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return result


def central_offset(data):
    signature, disk, dir_disk, disk_entries, entries, size, offset, comment = (
        END_RECORD.unpack_from(data, len(data) - END_RECORD.size)
    )
    directory_size = sum(46 + len(name) for name in REQUIRED_FILES)
    if (
        signature != 0x06054B50
        or disk != 0
        or dir_disk != 0
        or disk_entries != len(REQUIRED_FILES)
        or entries != len(REQUIRED_FILES)
        or comment != 0
        or size != directory_size
        or offset + size + END_RECORD.size != len(data)
    ):
        raise ValueError("Invalid Marketplace ZIP directory")
    return offset


def local_entry_end(data, item, offset, directory):
    signature, _, flags, method, _, _, checksum, size, expanded, name_size, extra = (
        LOCAL_HEADER.unpack_from(data, offset)
    )
    name_start = offset + LOCAL_HEADER.size
    name_end = name_start + name_size
    allowed_flags = 0x806 if item.compress_type == zipfile.ZIP_DEFLATED else 0x800
    if (
        signature != 0x04034B50
        or offset != item.header_offset
        or flags != item.flag_bits
        or flags & ~allowed_flags
        or method != item.compress_type
        or method not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
        or checksum != item.CRC
        or size != item.compress_size
        or expanded != item.file_size
        or not 0 < expanded <= MAX_MEMBER_BYTES
        or not 0 < size <= directory - name_end
        or (method == zipfile.ZIP_STORED and size != expanded)
        or data[name_start:name_end] != item.filename.encode("ascii")
        or extra
        or item.extra
        or item.comment
        or item.volume != 0
        or stat.S_ISLNK(item.external_attr >> 16)
        or item.orig_filename != item.filename
    ):
        raise ValueError("Invalid Marketplace ZIP member")
    return name_end + size


def read_member(compressed, item):
    if item.compress_type == zipfile.ZIP_DEFLATED:
        inflate = zlib.decompressobj(-zlib.MAX_WBITS)
        member = inflate.decompress(compressed, item.file_size + 1)
        if not inflate.eof or inflate.unconsumed_tail or inflate.unused_data:
            raise ValueError("Invalid Marketplace ZIP compression")
    else:
        member = compressed
    if len(member) != item.file_size or zlib.crc32(member) != item.CRC:
        raise ValueError("Marketplace ZIP member size or checksum is inconsistent")
    return member


def inspect(data):
    if not END_RECORD.size <= len(data) <= MAX_ZIP_BYTES:
        raise ValueError("ZIP exceeds its bounds")
    directory = central_offset(data)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = sorted(archive.infolist(), key=lambda item: item.header_offset)
        if len(entries) != len(REQUIRED_FILES) or {
            item.filename for item in entries
        } != REQUIRED_FILES:
            raise ValueError("Marketplace ZIP must contain only manifest.json and summary.json")

        members = []
        offset = 0
        for item in entries:
            offset = local_entry_end(data, item, offset, directory)
            members.append((item, offset - item.compress_size, offset))
        if offset != directory:
            raise ValueError("Unexpected data outside the ZIP members")

        contents = {}
        hashes = {}
        for item, start, end in members:
            member = read_member(data[start:end], item)
            contents[item.filename] = json.loads(
                member.decode("utf-8"),
                object_pairs_hook=unique_object,
            )
            hashes[item.filename] = hashlib.sha256(member).hexdigest()
    return {
        "manifest": contents["manifest.json"],
        "summary": contents["summary.json"],
        "memberHashes": hashes,
    }


if __name__ == "__main__":
    data = sys.stdin.buffer.read(MAX_ZIP_BYTES + 1)
    print(json.dumps(inspect(data)))
