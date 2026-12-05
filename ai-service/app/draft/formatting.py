import re
from datetime import date

_HARI_ID: tuple[str, ...] = (
    "Senin",
    "Selasa",
    "Rabu",
    "Kamis",
    "Jumat",
    "Sabtu",
    "Minggu",
)

_BULAN_ID: tuple[str, ...] = (
    "",
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
)

_TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


def format_tanggal(value: str | date) -> str:
    parsed = date.fromisoformat(value) if isinstance(value, str) else value
    hari = _HARI_ID[parsed.weekday()]
    bulan = _BULAN_ID[parsed.month]
    return f"{hari}, {parsed.day} {bulan} {parsed.year}"


def format_jam(value: str) -> str:
    if not _TIME_RE.fullmatch(value):
        raise ValueError(f"Format jam tidak valid: {value}")
    return f"{value.replace(':', '.')} WIB"
