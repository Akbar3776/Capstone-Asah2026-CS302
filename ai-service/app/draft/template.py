from app.draft.formatting import format_jam, format_tanggal
from app.draft.models import GenerateDraftRequest, MessageType, Segment
from app.schemas import PriorityLabel

SAPAAN: dict[Segment, str] = {
    "LANSIA": "Bapak/Ibu",
    "IBU": "Ibu",
    "MENENGAH_ATAS": "Kak",
    "UMUM": "Kak",
}


def _schedule_summary(req: GenerateDraftRequest) -> str:
    tanggal = format_tanggal(req.schedule.date)
    jam = format_jam(req.schedule.time)
    parts = [f"kelas {req.schedule.class_name} pada {tanggal} pukul {jam}"]
    if req.schedule.location:
        parts.append(f"di {req.schedule.location}")
    if req.schedule.coach_name:
        parts.append(f"bersama {req.schedule.coach_name}")
    return " ".join(parts)


def render_template(req: GenerateDraftRequest) -> str:
    sapaan = SAPAAN[req.customer.segment]
    name = req.customer.name
    jadwal = _schedule_summary(req)
    key: tuple[MessageType, PriorityLabel] = (req.message_type, req.priority)

    if key == ("REMINDER", "LOW"):
        return (
            f"Halo {sapaan} {name}, kami dari Gymnasyum menginformasikan jadwal {jadwal}. "
            "Sampai jumpa di sesi nanti, terima kasih."
        )
    if key == ("REMINDER", "MEDIUM"):
        return (
            f"Halo {sapaan} {name}, kami dari Gymnasyum mengingatkan jadwal {jadwal}. "
            "Mohon konfirmasi kehadirannya ya agar kami bisa menyiapkan tempat. Terima kasih."
        )
    if key == ("REMINDER", "HIGH"):
        return (
            f"Halo {sapaan} {name}, kami dari Gymnasyum ingin mengingatkan jadwal {jadwal}. "
            f"Kehadiran {sapaan} sangat kami nantikan; kabari kami ya bila berhalangan hadir. "
            "Terima kasih."
        )
    if key == ("FOLLOW_UP", "LOW"):
        return (
            f"Halo {sapaan} {name}, kami dari Gymnasyum mengabarkan tersedia jadwal {jadwal}. "
            "Bila berminat mengikuti sesi ini, silakan kabari kami ya. Terima kasih."
        )
    if key == ("FOLLOW_UP", "MEDIUM"):
        return (
            f"Halo {sapaan} {name}, sudah cukup lama tidak berjumpa di Gymnasyum. "
            f"Ada jadwal {jadwal} yang bisa diikuti. "
            "Kabari kami jika berkenan hadir ya, terima kasih."
        )
    return (
        f"Halo {sapaan} {name}, kami dari Gymnasyum rindu menyapa kembali dan mengajak mengikuti "
        f"{jadwal}. Kabari kami bila ada waktu atau kendala agar bisa kami bantu jadwalkan. "
        "Terima kasih."
    )
