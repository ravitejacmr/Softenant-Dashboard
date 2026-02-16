import base64
import json
import sqlite3
import re
import smtplib
import os
from datetime import date, datetime
from email.message import EmailMessage
from html import escape
from pathlib import Path
from typing import Annotated, Any

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .mcp_server import create_mcp_app
try:
    from rapidocr_onnxruntime import RapidOCR
except ImportError:  # pragma: no cover
    RapidOCR = None

try:
    from openai import OpenAI
except ImportError:  # pragma: no cover
    OpenAI = None

app = FastAPI(title="Softenant Dashboard API")
BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "backend" / "softenant.db"
CERTIFICATES_DIR = BASE_DIR / "backend" / "certificates"
REQUIRED_FEE_TERMS = {1, 2, 3, 4}
OCR_ENGINE = None
OPENAI_CLIENT = None
STUDENT_EXTRACT_FIELD_KEYS = (
    "full_name",
    "email",
    "phone",
    "course",
    "timings",
    "qualification",
    "mode",
    "total_fees",
    "fees_paid",
    "term_fees",
    "number_of_terms",
    "address",
)
MCP_RESOURCES = (
    "courses",
    "students",
    "fees",
    "trainers",
    "trainer_salaries",
    "staff",
    "staff_salaries",
    "certificates",
)


class StudentCreate(BaseModel):
    student_id: str | None = None
    full_name: str = ""
    email: str = ""
    phone: str = ""
    course: str = ""
    timings: str = ""
    qualification: str = ""
    mode: str = "Offline"
    total_fees: float = Field(default=0, ge=0)
    fees_paid: float = Field(default=0, ge=0)
    term_fees: int = Field(default=1, ge=1, le=4)
    number_of_terms: int = Field(default=4, ge=1, le=4)
    address: str = ""


class StudentUpdate(BaseModel):
    full_name: str = ""
    email: str = ""
    phone: str = ""
    course: str = ""
    timings: str = ""
    qualification: str = ""
    mode: str = "Offline"
    total_fees: float = Field(default=0, ge=0)
    fees_paid: float = Field(default=0, ge=0)
    term_fees: int = Field(default=1, ge=1, le=4)
    number_of_terms: int | None = Field(default=None, ge=1, le=4)
    address: str = ""


class FeeCreate(BaseModel):
    receipt_number: str | None = None
    student_id: str
    term: int = Field(ge=1, le=4)
    amount: float = Field(gt=0)
    payment_date: date


class FeeUpdate(BaseModel):
    term: int = Field(ge=1, le=4)
    amount: float = Field(gt=0)
    payment_date: date


class TrainerCreate(BaseModel):
    trainer_id: str | None = None
    full_name: str = ""
    email: str = ""
    phone: str = ""
    specialization: str | list[str] = Field(default_factory=list)
    mode: str = "Offline"
    address: str = ""


class TrainerUpdate(BaseModel):
    full_name: str = ""
    email: str = ""
    phone: str = ""
    specialization: str | list[str] = Field(default_factory=list)
    mode: str = "Offline"
    address: str = ""


class TrainerSalaryCreate(BaseModel):
    voucher_number: str | None = None
    trainer_id: str
    salary_month: str
    amount: float = Field(gt=0)
    paid_date: date


class TrainerSalaryUpdate(BaseModel):
    salary_month: str
    amount: float = Field(gt=0)
    paid_date: date


class StaffCreate(BaseModel):
    staff_id: str | None = None
    full_name: str = ""
    email: str = ""
    phone: str = ""
    designation: str = ""
    address: str = ""


class StaffUpdate(BaseModel):
    full_name: str = ""
    email: str = ""
    phone: str = ""
    designation: str = ""
    address: str = ""


class StaffSalaryCreate(BaseModel):
    voucher_number: str | None = None
    staff_id: str
    salary_month: str
    amount: float = Field(gt=0)
    paid_date: date


class StaffSalaryUpdate(BaseModel):
    salary_month: str
    amount: float = Field(gt=0)
    paid_date: date


class CourseFeePlanCreate(BaseModel):
    course_name: str = ""
    total_fees: float = Field(default=0, ge=0)
    duration: str = ""


class CourseFeePlanUpdate(BaseModel):
    course_name: str = ""
    total_fees: float = Field(default=0, ge=0)
    duration: str = ""


def get_ocr_engine():
    global OCR_ENGINE
    if OCR_ENGINE is not None:
        return OCR_ENGINE

    if RapidOCR is None:
        raise HTTPException(
            status_code=500,
            detail="OCR dependency is not installed. Install rapidocr-onnxruntime.",
        )

    try:
        OCR_ENGINE = RapidOCR()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to initialize OCR: {exc}") from exc

    return OCR_ENGINE


def get_openai_client():
    global OPENAI_CLIENT
    if OPENAI_CLIENT is not None:
        return OPENAI_CLIENT

    if OpenAI is None:
        return None

    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None

    try:
        OPENAI_CLIENT = OpenAI(api_key=api_key)
    except Exception:
        return None
    return OPENAI_CLIENT


def get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def generate_next_student_id(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT seq FROM sqlite_sequence WHERE name = 'students'"
    ).fetchone()
    current_sequence = int(row["seq"]) if row and row["seq"] is not None else 0
    next_id = current_sequence + 1
    return f"STU-{next_id:04d}"


def generate_next_receipt_number(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT seq FROM sqlite_sequence WHERE name = 'fees'"
    ).fetchone()
    current_sequence = int(row["seq"]) if row and row["seq"] is not None else 0
    next_receipt = current_sequence + 1
    return f"RCPT-{next_receipt:05d}"


def generate_next_trainer_id(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT seq FROM sqlite_sequence WHERE name = 'trainers'"
    ).fetchone()
    current_sequence = int(row["seq"]) if row and row["seq"] is not None else 0
    next_id = current_sequence + 1
    return f"TRN-{next_id:04d}"


def generate_next_salary_voucher(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT seq FROM sqlite_sequence WHERE name = 'trainer_salaries'"
    ).fetchone()
    current_sequence = int(row["seq"]) if row and row["seq"] is not None else 0
    next_id = current_sequence + 1
    return f"SAL-{next_id:05d}"


def generate_next_staff_id(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT seq FROM sqlite_sequence WHERE name = 'staff'"
    ).fetchone()
    current_sequence = int(row["seq"]) if row and row["seq"] is not None else 0
    next_id = current_sequence + 1
    return f"STF-{next_id:04d}"


def generate_next_staff_salary_voucher(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT seq FROM sqlite_sequence WHERE name = 'staff_salaries'"
    ).fetchone()
    current_sequence = int(row["seq"]) if row and row["seq"] is not None else 0
    next_id = current_sequence + 1
    return f"STFSAL-{next_id:05d}"


def _normalize_course_name(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def _normalize_student_mode(value: str) -> str:
    normalized = str(value or "").strip().lower()
    if normalized == "online":
        return "Online"
    if normalized == "offline":
        return "Offline"
    if normalized in {"online & offline", "online/offline", "online and offline", "hybrid"}:
        return "Online & Offline"
    raise HTTPException(
        status_code=400,
        detail="Student mode must be Online, Offline, or Online & Offline.",
    )


def _normalize_trainer_mode(value: str) -> str:
    normalized = str(value or "").strip().lower()
    if normalized == "online":
        return "Online"
    if normalized == "offline":
        return "Offline"
    if normalized in {"online & offline", "online/offline", "online and offline", "hybrid"}:
        return "Online & Offline"
    raise HTTPException(
        status_code=400,
        detail="Trainer mode must be Online, Offline, or Online & Offline.",
    )


def _parse_specialization_list(value: str | list[str] | None) -> list[str]:
    if value is None:
        return []

    raw_items: list[str] = []
    if isinstance(value, str):
        raw_items = [part for part in value.split(",")]
    else:
        for item in value:
            raw_items.extend(str(item).split(","))

    normalized_items: list[str] = []
    seen: set[str] = set()
    for item in raw_items:
        normalized_item = _normalize_course_name(str(item))
        if not normalized_item:
            continue
        key = normalized_item.lower()
        if key in seen:
            continue
        seen.add(key)
        normalized_items.append(normalized_item)

    return normalized_items


def _serialize_specialization_list(values: list[str]) -> str:
    return ", ".join(values)


def _to_whole_amount(value: Any) -> int:
    amount = float(value)
    if amount <= 0:
        return 0
    return int(amount + 0.5)


def _build_course_plan_payload(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "course_name": str(row["course_name"]),
        "total_fees": _to_whole_amount(row["total_fees"]),
        "duration": str(row["duration"]),
        "created_at": str(row["created_at"]),
        "updated_at": str(row["updated_at"]),
    }


def _fetch_mcp_resource_rows(
    connection: sqlite3.Connection,
    resource: str,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    query_map: dict[str, str] = {
        "courses": """
            SELECT id, course_name, total_fees, duration, created_at, updated_at
            FROM course_fee_plans
            ORDER BY LOWER(course_name) ASC, id ASC
        """,
        "students": """
            SELECT
                id,
                student_id,
                full_name,
                email,
                phone,
                course,
                timings,
                qualification,
                mode,
                total_fees,
                fees_paid,
                term_fees,
                number_of_terms,
                address,
                created_at
            FROM students
            ORDER BY datetime(created_at) DESC, id DESC
        """,
        "fees": """
            SELECT id, receipt_number, student_id, term, amount, payment_date, created_at
            FROM fees
            ORDER BY date(payment_date) DESC, id DESC
        """,
        "trainers": """
            SELECT id, trainer_id, full_name, email, phone, specialization, mode, address, created_at
            FROM trainers
            ORDER BY datetime(created_at) DESC, id DESC
        """,
        "trainer_salaries": """
            SELECT id, voucher_number, trainer_id, salary_month, amount, paid_date, created_at
            FROM trainer_salaries
            ORDER BY salary_month DESC, id DESC
        """,
        "staff": """
            SELECT id, staff_id, full_name, email, phone, designation, address, created_at
            FROM staff
            ORDER BY datetime(created_at) DESC, id DESC
        """,
        "staff_salaries": """
            SELECT id, voucher_number, staff_id, salary_month, amount, paid_date, created_at
            FROM staff_salaries
            ORDER BY salary_month DESC, id DESC
        """,
        "certificates": """
            SELECT
                id,
                student_id,
                certificate_file,
                generated_at,
                emailed_at,
                last_email_status,
                last_email_message,
                created_at,
                updated_at
            FROM certificate_records
            ORDER BY datetime(updated_at) DESC, id DESC
        """,
    }

    if resource not in query_map:
        raise HTTPException(status_code=400, detail="Unsupported MCP resource.")

    sql = query_map[resource]
    params: list[Any] = []
    if limit is not None:
        sql = f"{sql}\nLIMIT ?"
        params.append(int(limit))

    rows = connection.execute(sql, params).fetchall()
    records: list[dict[str, Any]] = []
    for row in rows:
        if resource == "courses":
            records.append(_build_course_plan_payload(row))
            continue

        record = dict(row)
        if resource == "students":
            record["total_fees"] = _to_whole_amount(record["total_fees"])
            record["fees_paid"] = _to_whole_amount(record["fees_paid"])
            record["term_fees"] = int(round(float(record["term_fees"]))) if record["term_fees"] is not None else 1
            record["number_of_terms"] = int(record["number_of_terms"]) if record["number_of_terms"] is not None else 4
        elif resource == "fees":
            record["amount"] = _to_whole_amount(record["amount"])
        elif resource in {"trainer_salaries", "staff_salaries"}:
            record["amount"] = float(record["amount"])

        records.append(record)

    return records


def _fetch_course_plan_by_name(connection: sqlite3.Connection, course_name: str) -> sqlite3.Row | None:
    normalized_name = _normalize_course_name(course_name)
    if not normalized_name:
        return None
    return connection.execute(
        """
        SELECT
            id, course_name, total_fees, duration, created_at, updated_at
        FROM course_fee_plans
        WHERE LOWER(course_name) = LOWER(?)
        LIMIT 1
        """,
        (normalized_name,),
    ).fetchone()


def _ensure_student_columns(connection: sqlite3.Connection) -> None:
    existing_columns = {
        str(row["name"])
        for row in connection.execute("PRAGMA table_info(students)").fetchall()
    }
    required_columns = [
        ("timings", "ALTER TABLE students ADD COLUMN timings TEXT NOT NULL DEFAULT ''"),
        ("qualification", "ALTER TABLE students ADD COLUMN qualification TEXT NOT NULL DEFAULT ''"),
        ("total_fees", "ALTER TABLE students ADD COLUMN total_fees REAL NOT NULL DEFAULT 0"),
        ("fees_paid", "ALTER TABLE students ADD COLUMN fees_paid REAL NOT NULL DEFAULT 0"),
        ("term_fees", "ALTER TABLE students ADD COLUMN term_fees REAL NOT NULL DEFAULT 1"),
        ("number_of_terms", "ALTER TABLE students ADD COLUMN number_of_terms INTEGER NOT NULL DEFAULT 4"),
        ("mode", "ALTER TABLE students ADD COLUMN mode TEXT NOT NULL DEFAULT 'Offline'"),
    ]
    for column_name, statement in required_columns:
        if column_name not in existing_columns:
            connection.execute(statement)

    connection.execute(
        """
        UPDATE students
        SET mode = CASE
            WHEN LOWER(TRIM(mode)) = 'online' THEN 'Online'
            WHEN LOWER(TRIM(mode)) = 'offline' THEN 'Offline'
            WHEN LOWER(TRIM(mode)) IN ('online & offline', 'online/offline', 'online and offline', 'hybrid') THEN 'Online & Offline'
            ELSE 'Offline'
        END
        """
    )


def _normalize_term_fees_values(connection: sqlite3.Connection) -> None:
    # Normalize legacy numeric term_fees values into valid term options: 1..4.
    connection.execute(
        """
        UPDATE students
        SET term_fees = CASE
            WHEN term_fees IS NULL THEN 1
            WHEN CAST(ROUND(term_fees) AS INTEGER) < 1 THEN 1
            WHEN CAST(ROUND(term_fees) AS INTEGER) > 4 THEN 4
            ELSE CAST(ROUND(term_fees) AS INTEGER)
        END
        """
    )


def _normalize_number_of_terms_values(connection: sqlite3.Connection) -> None:
    connection.execute(
        """
        UPDATE students
        SET number_of_terms = CASE
            WHEN number_of_terms IS NULL THEN 4
            WHEN CAST(ROUND(number_of_terms) AS INTEGER) < 1 THEN 1
            WHEN CAST(ROUND(number_of_terms) AS INTEGER) > 4 THEN 4
            ELSE CAST(ROUND(number_of_terms) AS INTEGER)
        END
        """
    )


def _ensure_course_plan_columns(connection: sqlite3.Connection) -> None:
    existing_columns = {
        str(row["name"])
        for row in connection.execute("PRAGMA table_info(course_fee_plans)").fetchall()
    }

    if "total_fees" not in existing_columns:
        connection.execute(
            "ALTER TABLE course_fee_plans ADD COLUMN total_fees REAL NOT NULL DEFAULT 0"
        )
        existing_columns.add("total_fees")

    if "duration" not in existing_columns:
        connection.execute(
            "ALTER TABLE course_fee_plans ADD COLUMN duration TEXT NOT NULL DEFAULT ''"
        )
        existing_columns.add("duration")

    term_columns = {"term_1_fee", "term_2_fee", "term_3_fee", "term_4_fee"}
    if term_columns.issubset(existing_columns):
        connection.execute(
            """
            UPDATE course_fee_plans
            SET total_fees = ROUND(
                COALESCE(term_1_fee, 0) + COALESCE(term_2_fee, 0) + COALESCE(term_3_fee, 0) + COALESCE(term_4_fee, 0),
                2
            )
            WHERE total_fees IS NULL OR total_fees <= 0
            """
        )


def _ensure_trainer_columns(connection: sqlite3.Connection) -> None:
    existing_columns = {
        str(row["name"])
        for row in connection.execute("PRAGMA table_info(trainers)").fetchall()
    }

    if "mode" not in existing_columns:
        connection.execute(
            "ALTER TABLE trainers ADD COLUMN mode TEXT NOT NULL DEFAULT 'Offline'"
        )

    connection.execute(
        """
        UPDATE trainers
        SET mode = CASE
            WHEN LOWER(TRIM(mode)) = 'online' THEN 'Online'
            WHEN LOWER(TRIM(mode)) = 'offline' THEN 'Offline'
            WHEN LOWER(TRIM(mode)) IN ('online & offline', 'online/offline', 'online and offline', 'hybrid') THEN 'Online & Offline'
            ELSE 'Offline'
        END
        """
    )


def init_db() -> None:
    with get_connection() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS students (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL,
                phone TEXT NOT NULL,
                course TEXT NOT NULL,
                timings TEXT NOT NULL,
                qualification TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'Offline',
                total_fees REAL NOT NULL DEFAULT 0,
                fees_paid REAL NOT NULL DEFAULT 0,
                term_fees REAL NOT NULL DEFAULT 1,
                number_of_terms INTEGER NOT NULL DEFAULT 4,
                address TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS course_fee_plans (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                course_name TEXT NOT NULL UNIQUE,
                total_fees REAL NOT NULL DEFAULT 0 CHECK(total_fees >= 0),
                duration TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        _ensure_course_plan_columns(connection)
        _ensure_student_columns(connection)
        _normalize_term_fees_values(connection)
        _normalize_number_of_terms_values(connection)
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS fees (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                receipt_number TEXT NOT NULL UNIQUE,
                student_id TEXT NOT NULL,
                term INTEGER NOT NULL CHECK(term BETWEEN 1 AND 4),
                amount REAL NOT NULL CHECK(amount > 0),
                payment_date TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(student_id) REFERENCES students(student_id)
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS trainers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trainer_id TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL,
                phone TEXT NOT NULL,
                specialization TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'Offline',
                address TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        _ensure_trainer_columns(connection)
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS trainer_salaries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                voucher_number TEXT NOT NULL UNIQUE,
                trainer_id TEXT NOT NULL,
                salary_month TEXT NOT NULL,
                amount REAL NOT NULL CHECK(amount > 0),
                paid_date TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(trainer_id) REFERENCES trainers(trainer_id)
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS staff (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                staff_id TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL,
                phone TEXT NOT NULL,
                designation TEXT NOT NULL,
                address TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS staff_salaries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                voucher_number TEXT NOT NULL UNIQUE,
                staff_id TEXT NOT NULL,
                salary_month TEXT NOT NULL,
                amount REAL NOT NULL CHECK(amount > 0),
                paid_date TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(staff_id) REFERENCES staff(staff_id)
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS certificate_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id TEXT NOT NULL UNIQUE,
                certificate_file TEXT NOT NULL,
                generated_at TEXT NOT NULL,
                emailed_at TEXT,
                last_email_status TEXT,
                last_email_message TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(student_id) REFERENCES students(student_id)
            )
            """
        )
        connection.commit()


def _normalize_spaces(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def _empty_student_extract_fields() -> dict[str, str]:
    return {key: "" for key in STUDENT_EXTRACT_FIELD_KEYS}


def _normalize_mode_text(value: str) -> str:
    normalized = _normalize_spaces(value).lower()
    normalized = normalized.replace("onine", "online").replace("offine", "offline").replace("ofline", "offline")
    normalized = re.sub(r"[^a-z&/ ]", "", normalized)
    if "online" in normalized and "offline" in normalized:
        return "Online & Offline"
    if "online" in normalized:
        return "Online"
    if "offline" in normalized:
        return "Offline"
    return _normalize_spaces(value)


def _normalize_amount_text(value: str) -> str:
    candidate = str(value or "").replace(",", "")
    candidate = candidate.replace("O", "0").replace("o", "0")
    match = re.search(r"\d+(?:\.\d+)?", candidate)
    if not match:
        return ""
    try:
        amount = float(match.group(0))
    except ValueError:
        return ""
    if amount < 0:
        return ""
    return str(int(amount + 0.5))


def _normalize_terms_text(value: str) -> str:
    candidate = _normalize_spaces(value).lower()
    digit_match = re.search(r"[1-4]", candidate)
    if digit_match:
        return digit_match.group(0)
    word_to_digit = {"one": "1", "two": "2", "three": "3", "four": "4"}
    for word, digit in word_to_digit.items():
        if word in candidate:
            return digit
    return ""


def _normalize_phone_text(value: str) -> str:
    candidate = _normalize_spaces(value).replace("O", "0").replace("o", "0")
    if not candidate:
        return ""
    digits = re.sub(r"\D", "", candidate)
    if 10 <= len(digits) <= 15:
        if candidate.startswith("+"):
            return f"+{digits}"
        return digits
    return candidate


def _normalize_email_text(value: str) -> str:
    candidate = _normalize_spaces(value).replace(" ", "")
    candidate = candidate.replace(",", ".")
    email_match = re.search(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", candidate)
    if not email_match:
        return candidate.lower()
    return email_match.group(0).lower()


def _normalize_student_extract_fields(fields: dict[str, str] | None) -> dict[str, str]:
    normalized = _empty_student_extract_fields()
    source = fields or {}
    for key in STUDENT_EXTRACT_FIELD_KEYS:
        raw = source.get(key, "")
        normalized[key] = _normalize_spaces(str(raw))

    normalized["full_name"] = re.sub(r"\s{2,}", " ", normalized["full_name"]).strip(" :.-")
    normalized["email"] = _normalize_email_text(normalized["email"])
    normalized["phone"] = _normalize_phone_text(normalized["phone"])
    normalized["course"] = normalized["course"].strip(" :.-")
    normalized["timings"] = normalized["timings"].strip(" :.-")
    normalized["qualification"] = normalized["qualification"].strip(" :.-")
    normalized["mode"] = _normalize_mode_text(normalized["mode"])
    normalized["total_fees"] = _normalize_amount_text(normalized["total_fees"])
    normalized["fees_paid"] = _normalize_amount_text(normalized["fees_paid"])
    normalized["term_fees"] = _normalize_terms_text(normalized["term_fees"])
    normalized["number_of_terms"] = _normalize_terms_text(normalized["number_of_terms"])
    normalized["address"] = normalized["address"].strip(" :.-")

    return normalized


def _extract_json_object(raw_text: str) -> dict[str, Any] | None:
    candidate = str(raw_text or "").strip()
    if not candidate:
        return None

    if candidate.startswith("```"):
        candidate = re.sub(r"^\s*```(?:json)?\s*", "", candidate, flags=re.IGNORECASE)
        candidate = re.sub(r"\s*```\s*$", "", candidate)

    for payload_text in (candidate,):
        try:
            parsed = json.loads(payload_text)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            return parsed

    match = re.search(r"\{.*\}", candidate, flags=re.DOTALL)
    if not match:
        return None

    try:
        parsed = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    if isinstance(parsed, dict):
        return parsed
    return None


def _extract_with_openai_vision(raw_bytes: bytes, content_type: str) -> tuple[str, dict[str, str]] | None:
    client = get_openai_client()
    if client is None:
        return None

    safe_content_type = content_type if str(content_type).startswith("image/") else "image/jpeg"
    model = os.getenv("OPENAI_VISION_MODEL", "gpt-4.1-mini").strip() or "gpt-4.1-mini"
    image_data = base64.b64encode(raw_bytes).decode("ascii")
    data_url = f"data:{safe_content_type};base64,{image_data}"
    fields_example = ",\n      ".join(f'"{key}": ""' for key in STUDENT_EXTRACT_FIELD_KEYS)
    prompt = (
        "Extract all readable text and student details from this image.\n"
        "Return ONLY valid JSON with shape:\n"
        "{\n"
        '  "text": "full extracted text with new lines",\n'
        "  \"fields\": {\n"
        f"      {fields_example}\n"
        "  }\n"
        "}\n"
        "For missing/unclear fields, keep an empty string."
    )

    try:
        response = client.responses.create(
            model=model,
            input=[
                {
                    "role": "user",
                    "content": [
                        {"type": "input_text", "text": prompt},
                        {"type": "input_image", "image_url": data_url},
                    ],
                }
            ],
            max_output_tokens=1500,
        )
    except Exception:
        return None

    payload = _extract_json_object(getattr(response, "output_text", ""))
    if not payload:
        return None

    extracted_text = str(payload.get("text", "")).replace("\r", "\n").strip()
    raw_fields = payload.get("fields") if isinstance(payload.get("fields"), dict) else {}
    normalized_fields = _normalize_student_extract_fields(raw_fields)
    if not any(normalized_fields.values()) and extracted_text:
        normalized_fields = parse_student_fields(extracted_text)
    if not extracted_text:
        extracted_text = "\n".join(
            value for value in normalized_fields.values() if value
        )
    return extracted_text, normalized_fields


def _build_ocr_variants(decoded_image: np.ndarray) -> list[np.ndarray]:
    variants: list[np.ndarray] = [decoded_image]
    gray = cv2.cvtColor(decoded_image, cv2.COLOR_BGR2GRAY)
    height, width = gray.shape[:2]
    longest_edge = max(height, width)
    if longest_edge < 1400:
        scale = min(2.0, 1400.0 / max(float(longest_edge), 1.0))
        gray = cv2.resize(gray, dsize=None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)

    denoised = cv2.bilateralFilter(gray, 7, 50, 50)
    otsu = cv2.threshold(denoised, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    adaptive = cv2.adaptiveThreshold(
        denoised,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        35,
        11,
    )

    for variant in (gray, denoised, otsu, adaptive):
        variants.append(cv2.cvtColor(variant, cv2.COLOR_GRAY2BGR))

    return variants


def _ocr_result_to_text(ocr_result: Any) -> str:
    if not isinstance(ocr_result, list):
        return ""
    lines: list[str] = []
    for item in ocr_result:
        if not isinstance(item, (list, tuple)) or len(item) < 2:
            continue
        candidate = _normalize_spaces(str(item[1]))
        if not candidate:
            continue
        lines.append(candidate)
    return "\n".join(lines)


def _score_extracted_student_text(extracted_text: str) -> int:
    if not extracted_text:
        return -1
    lowered = extracted_text.lower()
    score = len(extracted_text)
    if re.search(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", extracted_text):
        score += 120
    if re.search(r"(?:\+?\d[\d\-\s()]{7,}\d)", extracted_text):
        score += 80

    for keyword in ("name", "email", "phone", "course", "timings", "qualification", "mode", "fees", "address"):
        if keyword in lowered:
            score += 20

    return score


def _extract_with_rapidocr(decoded_image: np.ndarray) -> str:
    ocr_engine = get_ocr_engine()
    best_text = ""
    best_score = -1
    last_exception: Exception | None = None

    for variant in _build_ocr_variants(decoded_image):
        try:
            ocr_result, _ = ocr_engine(variant)
        except Exception as exc:
            last_exception = exc
            continue

        candidate_text = _ocr_result_to_text(ocr_result)
        candidate_score = _score_extracted_student_text(candidate_text)
        if candidate_score > best_score:
            best_score = candidate_score
            best_text = candidate_text

    if best_text:
        return best_text
    if last_exception:
        raise last_exception
    return ""


def parse_student_fields(extracted_text: str) -> dict[str, str]:
    cleaned_text = extracted_text.replace("\r", "\n")
    lines = [_normalize_spaces(line) for line in cleaned_text.split("\n") if _normalize_spaces(line)]
    field_aliases = {
        "full_name": {"name", "full name", "student name", "bom name", "bom mame"},
        "email": {"email", "mail", "email id", "email address"},
        "phone": {"phone", "phone number", "mobile", "mobile number", "contact", "contact number"},
        "course": {"course", "program", "department"},
        "timings": {"timings", "timing", "class timing", "batch timing", "schedule"},
        "qualification": {"qualification", "qualifications", "education", "educational qualification"},
        "mode": {"mode", "learning mode", "training mode", "class mode"},
        "total_fees": {"total fees", "total fee", "course fees", "fees total"},
        "fees_paid": {"fees paid", "fee paid", "paid fees", "paid amount", "fees padi"},
        "term_fees": {"term fees", "term fee", "per term fee", "per term fees"},
        "number_of_terms": {"number of terms", "no of terms", "total terms", "terms count"},
        "address": {"address", "residence", "location"},
    }
    alias_to_field = {
        alias: field_name for field_name, aliases in field_aliases.items() for alias in aliases
    }
    ordered_aliases = sorted(alias_to_field.keys(), key=len, reverse=True)

    fields = {
        "full_name": "",
        "email": "",
        "phone": "",
        "course": "",
        "timings": "",
        "qualification": "",
        "mode": "",
        "total_fees": "",
        "fees_paid": "",
        "term_fees": "",
        "number_of_terms": "",
        "address": "",
    }

    active_field = ""

    for line in lines:
        matched_alias = False
        for alias in ordered_aliases:
            alias_match = re.match(
                rf"^\s*{re.escape(alias)}\b\s*[:\-]?\s*(.*)$",
                line,
                flags=re.IGNORECASE,
            )
            if not alias_match:
                continue

            mapped_field = alias_to_field[alias]
            value = _normalize_spaces(alias_match.group(1))
            fields[mapped_field] = value
            if mapped_field == "address" or not value:
                active_field = mapped_field
            else:
                active_field = ""
            matched_alias = True
            break

        if matched_alias:
            continue

        # Continue multiline values when OCR puts the label and value on separate lines.
        if active_field:
            if active_field == "address":
                fields["address"] = _normalize_spaces(f"{fields['address']} {line}")
                continue

            if not fields[active_field]:
                fields[active_field] = line.lstrip(":.- ").strip()
            active_field = ""

    # Minimal fallback for formats without explicit labels.
    if not fields["full_name"]:
        for raw_line in lines:
            candidate = re.sub(r"^[^A-Za-z]+", "", raw_line).strip()
            if (
                re.fullmatch(r"[A-Za-z][A-Za-z\s.'-]+", candidate)
                and len(candidate.split()) >= 2
                and len(candidate) <= 60
            ):
                fields["full_name"] = candidate
                break

    if not fields["full_name"]:
        single_word_buffer: list[str] = []
        for raw_line in lines:
            candidate = re.sub(r"^[^A-Za-z]+", "", raw_line).strip()
            if re.fullmatch(r"[A-Za-z][A-Za-z.'-]{1,29}", candidate):
                single_word_buffer.append(candidate)
                if len(single_word_buffer) == 2:
                    fields["full_name"] = f"{single_word_buffer[0]} {single_word_buffer[1]}"
                    break
                continue
            single_word_buffer = []

    if not fields["email"]:
        email_match = re.search(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", cleaned_text)
        fields["email"] = email_match.group(0) if email_match else ""

    if not fields["phone"]:
        phone_candidates = re.findall(r"(?:\+?\d[\d\-\s()]{7,}\d)", cleaned_text)
        for candidate in phone_candidates:
            value = candidate.strip()
            digits = re.sub(r"\D", "", value)
            if re.fullmatch(r"\d{1,2}[-/]\d{1,2}[-/]\d{2,4}", value):
                continue
            if 10 <= len(digits) <= 15:
                fields["phone"] = value
                break

    return _normalize_student_extract_fields(fields)


def _current_timestamp() -> str:
    return datetime.now().replace(microsecond=0).isoformat(sep=" ")


def _is_email_simulation_enabled() -> bool:
    flag = os.getenv("CERT_EMAIL_SIMULATE", "1").strip().lower()
    return flag not in {"0", "false", "no"}


def _build_certificate_html(student: dict[str, Any], generated_at: str) -> str:
    student_id = escape(str(student.get("student_id", "")))
    full_name = escape(str(student.get("full_name", "")))
    course = escape(str(student.get("course", "")))
    total_paid = escape(f"{float(student.get('total_paid', 0.0)):.2f}")
    completed_on = escape(str(student.get("last_payment_date", "-")))
    generated_on = escape(generated_at)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Completion Certificate - {student_id}</title>
  <style>
    body {{
      font-family: "Times New Roman", serif;
      background: #f8fafc;
      margin: 0;
      padding: 32px;
    }}
    .certificate {{
      max-width: 900px;
      margin: 0 auto;
      border: 8px double #1d4ed8;
      background: #ffffff;
      padding: 40px;
    }}
    .heading {{
      text-align: center;
      font-size: 44px;
      margin: 0 0 20px;
      color: #0f172a;
    }}
    .subtitle {{
      text-align: center;
      font-size: 20px;
      margin: 0 0 28px;
      color: #334155;
    }}
    .line {{
      font-size: 22px;
      margin: 16px 0;
      color: #111827;
    }}
    .name {{
      font-size: 36px;
      text-align: center;
      margin: 20px 0;
      color: #1e3a8a;
      font-weight: 700;
    }}
    .foot {{
      margin-top: 34px;
      font-size: 16px;
      color: #475569;
      display: flex;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }}
  </style>
</head>
<body>
  <div class="certificate">
    <h1 class="heading">Course Completion Certificate</h1>
    <p class="subtitle">This is to certify that</p>
    <p class="name">{full_name}</p>
    <p class="line">Student ID: <strong>{student_id}</strong></p>
    <p class="line">has successfully completed all fee payments for the course <strong>{course}</strong>.</p>
    <p class="line">Total Fees Paid: <strong>{total_paid}</strong></p>
    <p class="line">Completion Date: <strong>{completed_on}</strong></p>
    <div class="foot">
      <span>Generated At: {generated_on}</span>
      <span>Softenant Dashboard</span>
    </div>
  </div>
</body>
</html>
"""


def _fetch_certificate_candidate(connection: sqlite3.Connection, student_id: str) -> sqlite3.Row | None:
    return connection.execute(
        """
        SELECT
            s.id,
            s.student_id,
            s.full_name,
            s.email,
            s.phone,
            s.course,
            s.address,
            s.created_at,
            COUNT(DISTINCT CASE WHEN f.term BETWEEN 1 AND 4 THEN f.term END) AS paid_terms_count,
            COUNT(1) AS fee_receipts_count,
            ROUND(COALESCE(SUM(f.amount), 0), 2) AS total_paid,
            ROUND(COALESCE(c.total_fees, s.total_fees), 2) AS required_total_fees,
            MIN(date(f.payment_date)) AS first_payment_date,
            MAX(date(f.payment_date)) AS last_payment_date,
            cr.certificate_file,
            cr.generated_at,
            cr.emailed_at,
            cr.last_email_status,
            cr.last_email_message
        FROM students s
        INNER JOIN fees f ON f.student_id = s.student_id
        LEFT JOIN course_fee_plans c ON LOWER(c.course_name) = LOWER(s.course)
        LEFT JOIN certificate_records cr ON cr.student_id = s.student_id
        WHERE s.student_id = ?
        GROUP BY
            s.id, s.student_id, s.full_name, s.email, s.phone, s.course, s.address, s.created_at, s.total_fees, c.total_fees,
            cr.certificate_file, cr.generated_at, cr.emailed_at, cr.last_email_status, cr.last_email_message
        HAVING ROUND(COALESCE(SUM(f.amount), 0), 2) >= ROUND(COALESCE(c.total_fees, s.total_fees), 2)
        """,
        (student_id,),
    ).fetchone()


def _write_certificate_file(student_row: sqlite3.Row) -> tuple[Path, str, str]:
    CERTIFICATES_DIR.mkdir(parents=True, exist_ok=True)
    student_id = str(student_row["student_id"]).upper()
    generated_at = _current_timestamp()
    filename = f"{student_id.replace('-', '_')}_certificate.html"
    file_path = CERTIFICATES_DIR / filename
    html = _build_certificate_html(
        {
            "student_id": str(student_row["student_id"]),
            "full_name": str(student_row["full_name"]),
            "course": str(student_row["course"]),
            "total_paid": _to_whole_amount(student_row["total_paid"]),
            "last_payment_date": str(student_row["last_payment_date"]),
        },
        generated_at,
    )
    file_path.write_text(html, encoding="utf-8")
    relative_path = file_path.relative_to(BASE_DIR).as_posix()
    return file_path, relative_path, generated_at


def _send_certificate_email(
    student_name: str,
    recipient_email: str,
    certificate_path: Path,
) -> tuple[bool, str]:
    if _is_email_simulation_enabled():
        return (
            True,
            "Email simulated. Set CERT_EMAIL_SIMULATE=0 and configure CERT_SMTP_* variables for real email.",
        )

    smtp_host = os.getenv("CERT_SMTP_HOST", "").strip()
    smtp_port = int(os.getenv("CERT_SMTP_PORT", "587"))
    smtp_username = os.getenv("CERT_SMTP_USERNAME", "").strip()
    smtp_password = os.getenv("CERT_SMTP_PASSWORD", "")
    smtp_from = os.getenv("CERT_SMTP_FROM", "").strip() or smtp_username
    smtp_use_tls = os.getenv("CERT_SMTP_USE_TLS", "1").strip().lower() not in {"0", "false", "no"}

    if not smtp_host or not smtp_from:
        raise ValueError("Email config missing. Set CERT_SMTP_HOST and CERT_SMTP_FROM.")

    message = EmailMessage()
    message["Subject"] = f"Course Completion Certificate - {student_name}"
    message["From"] = smtp_from
    message["To"] = recipient_email
    message.set_content(
        f"Dear {student_name},\n\nCongratulations. Your completion certificate is attached.\n\nRegards,\nSoftenant"
    )

    certificate_bytes = certificate_path.read_bytes()
    message.add_attachment(
        certificate_bytes,
        maintype="text",
        subtype="html",
        filename=certificate_path.name,
    )

    with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as server:
        if smtp_use_tls:
            server.starttls()
        if smtp_username:
            server.login(smtp_username, smtp_password)
        server.send_message(message)

    return False, "Email sent successfully."


def _fetch_student_contact(connection: sqlite3.Connection, student_id: str) -> sqlite3.Row | None:
    return connection.execute(
        """
        SELECT student_id, full_name, email, course
        FROM students
        WHERE student_id = ?
        """,
        (student_id,),
    ).fetchone()


def _fetch_paid_terms(connection: sqlite3.Connection, student_id: str) -> set[int]:
    rows = connection.execute(
        """
        SELECT DISTINCT term
        FROM fees
        WHERE student_id = ? AND term BETWEEN 1 AND 4
        """,
        (student_id,),
    ).fetchall()
    return {int(row["term"]) for row in rows}


def _send_term_fee_email(
    student_name: str,
    recipient_email: str,
    student_id: str,
    course: str,
    paid_term: int,
    paid_terms_after: set[int],
) -> tuple[bool, str]:
    if _is_email_simulation_enabled():
        return (
            True,
            "Email simulated. Set CERT_EMAIL_SIMULATE=0 and configure CERT_SMTP_* variables for real email.",
        )

    smtp_host = os.getenv("CERT_SMTP_HOST", "").strip()
    smtp_port = int(os.getenv("CERT_SMTP_PORT", "587"))
    smtp_username = os.getenv("CERT_SMTP_USERNAME", "").strip()
    smtp_password = os.getenv("CERT_SMTP_PASSWORD", "")
    smtp_from = os.getenv("CERT_SMTP_FROM", "").strip() or smtp_username
    smtp_use_tls = os.getenv("CERT_SMTP_USE_TLS", "1").strip().lower() not in {"0", "false", "no"}

    if not smtp_host or not smtp_from:
        raise ValueError("Email config missing. Set CERT_SMTP_HOST and CERT_SMTP_FROM.")

    sorted_terms = sorted(paid_terms_after)
    terms_text = ", ".join(f"Term {term}" for term in sorted_terms) if sorted_terms else "None"
    total_required_terms = len(REQUIRED_FEE_TERMS)
    completion_text = ""
    if len(paid_terms_after) == total_required_terms:
        completion_text = "\n\nGreat news: all 4 terms are now paid."

    message = EmailMessage()
    message["Subject"] = f"Fee Payment Received - Term {paid_term} - {student_name}"
    message["From"] = smtp_from
    message["To"] = recipient_email
    message.set_content(
        (
            f"Dear {student_name},\n\n"
            f"We have received your Term {paid_term} fee payment.\n"
            f"Student ID: {student_id}\n"
            f"Course: {course}\n"
            f"Paid Terms: {terms_text} ({len(paid_terms_after)}/{total_required_terms})"
            f"{completion_text}\n\n"
            "Regards,\nSoftenant"
        )
    )

    with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as server:
        if smtp_use_tls:
            server.starttls()
        if smtp_username:
            server.login(smtp_username, smtp_password)
        server.send_message(message)

    return False, "Term payment email sent successfully."


def _send_term_paid_notification_best_effort(
    connection: sqlite3.Connection,
    student_id: str,
    paid_term: int,
    paid_terms_before: set[int],
) -> str:
    paid_terms_after = _fetch_paid_terms(connection, student_id)
    normalized_term = int(paid_term)

    if normalized_term in paid_terms_before or normalized_term not in paid_terms_after:
        return "Term payment email not sent (term was already covered)."

    student_row = _fetch_student_contact(connection, student_id)
    if not student_row:
        return "Term payment email not sent (student details not found)."

    recipient_email = str(student_row["email"]).strip()
    if not recipient_email:
        return "Term payment email not sent (student email is missing)."

    try:
        simulated, status_message = _send_term_fee_email(
            student_name=str(student_row["full_name"]),
            recipient_email=recipient_email,
            student_id=str(student_row["student_id"]),
            course=str(student_row["course"]),
            paid_term=normalized_term,
            paid_terms_after=paid_terms_after,
        )
        return f"{'Simulated' if simulated else 'Sent'}: {status_message}"
    except Exception as exc:
        return f"Failed to send term payment email: {exc}"


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5500",
        "http://127.0.0.1:5500",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=BASE_DIR), name="static")
init_db()


@app.middleware("http")
async def disable_browser_cache(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path.lower()

    if path == "/" or path.endswith(".js") or path.endswith(".css") or path.endswith(".html"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"

    return response


@app.get("/")
def root() -> FileResponse:
    return FileResponse(BASE_DIR / "index.html")


@app.get("/api")
def api_health() -> dict[str, str]:
    return {"message": "Softenant backend is running"}


@app.get("/api/mcp/data")
def get_mcp_data(
    resource: str = Query(default="all"),
    include_related: bool = Query(default=False),
    limit: Annotated[int | None, Query(ge=1, le=1000)] = None,
) -> dict[str, Any]:
    normalized_resource = resource.strip().lower()
    valid_resources = {"all", *MCP_RESOURCES}
    if normalized_resource not in valid_resources:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid resource. Use one of: {', '.join(sorted(valid_resources))}",
        )

    generated_at = datetime.utcnow().replace(microsecond=0).isoformat() + "Z"

    if include_related and normalized_resource in {"students", "trainers", "staff"}:
        if normalized_resource == "students":
            records = list_students().get("students", [])
        elif normalized_resource == "trainers":
            records = list_trainers().get("trainers", [])
        else:
            records = list_staff().get("staff", [])

        if limit is not None:
            records = records[:limit]

        return {
            "resource": normalized_resource,
            "generated_at": generated_at,
            "include_related": include_related,
            "limit": limit,
            "count": len(records),
            "records": records,
        }

    if include_related and normalized_resource == "all":
        with get_connection() as connection:
            datasets = {
                "courses": list_course_fee_plans().get("courses", []),
                "students": list_students().get("students", []),
                "fees": _fetch_mcp_resource_rows(connection, "fees", limit),
                "trainers": list_trainers().get("trainers", []),
                "trainer_salaries": _fetch_mcp_resource_rows(connection, "trainer_salaries", limit),
                "staff": list_staff().get("staff", []),
                "staff_salaries": _fetch_mcp_resource_rows(connection, "staff_salaries", limit),
                "certificates": _fetch_mcp_resource_rows(connection, "certificates", limit),
            }
        if limit is not None:
            datasets["courses"] = datasets["courses"][:limit]
            datasets["students"] = datasets["students"][:limit]
            datasets["trainers"] = datasets["trainers"][:limit]
            datasets["staff"] = datasets["staff"][:limit]
        return {
            "resource": "all",
            "generated_at": generated_at,
            "include_related": include_related,
            "limit": limit,
            "counts": {key: len(value) for key, value in datasets.items()},
            "datasets": datasets,
        }

    with get_connection() as connection:
        if normalized_resource == "all":
            datasets: dict[str, list[dict[str, Any]]] = {}
            for item in MCP_RESOURCES:
                datasets[item] = _fetch_mcp_resource_rows(connection, item, limit)

            return {
                "resource": "all",
                "generated_at": generated_at,
                "include_related": include_related,
                "limit": limit,
                "counts": {key: len(value) for key, value in datasets.items()},
                "datasets": datasets,
            }

        records = _fetch_mcp_resource_rows(connection, normalized_resource, limit)
        return {
            "resource": normalized_resource,
            "generated_at": generated_at,
            "include_related": include_related,
            "limit": limit,
            "count": len(records),
            "records": records,
        }


@app.get("/api/courses")
def list_course_fee_plans(
    course_name: str | None = None,
) -> dict[str, list[dict[str, Any]]]:
    where_sql = ""
    params: list[Any] = []
    if course_name:
        where_sql = "WHERE LOWER(course_name) LIKE ?"
        params.append(f"%{_normalize_course_name(course_name).lower()}%")

    with get_connection() as connection:
        rows = connection.execute(
            f"""
            SELECT id, course_name, total_fees, duration, created_at, updated_at
            FROM course_fee_plans
            {where_sql}
            ORDER BY LOWER(course_name) ASC, id ASC
            """,
            params,
        ).fetchall()

    return {"courses": [_build_course_plan_payload(row) for row in rows]}


@app.post("/api/courses")
def create_course_fee_plan(payload: CourseFeePlanCreate) -> dict[str, Any]:
    course_name = _normalize_course_name(payload.course_name)
    duration = _normalize_spaces(payload.duration)
    if not course_name:
        raise HTTPException(status_code=400, detail="Course name is required.")
    if not duration:
        raise HTTPException(status_code=400, detail="Duration is required.")

    with get_connection() as connection:
        try:
            cursor = connection.execute(
                """
                INSERT INTO course_fee_plans (
                    course_name, total_fees, duration, updated_at
                )
                VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                """,
                (
                    course_name,
                    _to_whole_amount(payload.total_fees),
                    duration,
                ),
            )
            connection.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="Course already exists.") from exc

        row = connection.execute(
            """
            SELECT id, course_name, total_fees, duration, created_at, updated_at
            FROM course_fee_plans
            WHERE id = ?
            """,
            (int(cursor.lastrowid),),
        ).fetchone()

    if not row:
        raise HTTPException(status_code=500, detail="Failed to load created course plan.")
    return _build_course_plan_payload(row)


@app.put("/api/courses/{course_id}")
def update_course_fee_plan(course_id: int, payload: CourseFeePlanUpdate) -> dict[str, Any]:
    if course_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid course ID.")

    course_name = _normalize_course_name(payload.course_name)
    duration = _normalize_spaces(payload.duration)
    if not course_name:
        raise HTTPException(status_code=400, detail="Course name is required.")
    if not duration:
        raise HTTPException(status_code=400, detail="Duration is required.")

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT id FROM course_fee_plans WHERE id = ?",
            (course_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Course plan not found.")

        duplicate = connection.execute(
            """
            SELECT id FROM course_fee_plans
            WHERE LOWER(course_name) = LOWER(?) AND id <> ?
            """,
            (course_name, course_id),
        ).fetchone()
        if duplicate:
            raise HTTPException(status_code=409, detail="Another course already uses this name.")

        connection.execute(
            """
            UPDATE course_fee_plans
            SET
                course_name = ?,
                total_fees = ?,
                duration = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (
                course_name,
                _to_whole_amount(payload.total_fees),
                duration,
                course_id,
            ),
        )
        connection.commit()

        row = connection.execute(
            """
            SELECT id, course_name, total_fees, duration, created_at, updated_at
            FROM course_fee_plans
            WHERE id = ?
            """,
            (course_id,),
        ).fetchone()

    if not row:
        raise HTTPException(status_code=500, detail="Failed to load updated course plan.")
    return _build_course_plan_payload(row)


@app.delete("/api/courses/{course_id}")
def delete_course_fee_plan(course_id: int) -> dict[str, Any]:
    if course_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid course ID.")

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT course_name FROM course_fee_plans WHERE id = ?",
            (course_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Course plan not found.")

        connection.execute("DELETE FROM course_fee_plans WHERE id = ?", (course_id,))
        connection.commit()

    return {
        "id": course_id,
        "course_name": str(existing["course_name"]),
        "message": "Course plan deleted successfully.",
    }


@app.get("/api/fees/recommended-amount")
def get_recommended_fee_amount(
    student_id: str,
    term: Annotated[int, Query(ge=1, le=4)],
) -> dict[str, Any]:
    normalized_student_id = student_id.strip().upper()
    if not normalized_student_id:
        raise HTTPException(status_code=400, detail="Student ID is required.")

    with get_connection() as connection:
        student = connection.execute(
            """
            SELECT
                s.student_id,
                s.course,
                s.total_fees,
                c.total_fees AS course_total_fees
            FROM students
            s
            LEFT JOIN course_fee_plans c ON LOWER(c.course_name) = LOWER(s.course)
            WHERE s.student_id = ?
            """,
            (normalized_student_id,),
        ).fetchone()
        if not student:
            raise HTTPException(status_code=404, detail="Student not found.")

        total_fees = _to_whole_amount(
            student["course_total_fees"] if student["course_total_fees"] is not None else student["total_fees"]
        )
        paid_amount_row = connection.execute(
            "SELECT ROUND(COALESCE(SUM(amount), 0), 2) AS paid_amount FROM fees WHERE student_id = ?",
            (normalized_student_id,),
        ).fetchone()
        paid_amount = _to_whole_amount(paid_amount_row["paid_amount"]) if paid_amount_row else 0

        paid_terms = {
            int(row["term"])
            for row in connection.execute(
                "SELECT DISTINCT term FROM fees WHERE student_id = ? AND term BETWEEN 1 AND 4",
                (normalized_student_id,),
            ).fetchall()
        }

        if int(term) in paid_terms:
            return {
                "student_id": normalized_student_id,
                "course": str(student["course"]),
                "term": int(term),
                "recommended_amount": 0,
                "total_fees": total_fees,
                "message": f"Term {int(term)} is already paid.",
            }

        remaining_amount = max(total_fees - paid_amount, 0)
        remaining_terms_count = max(len(REQUIRED_FEE_TERMS - paid_terms), 1)
        recommended_amount = _to_whole_amount(remaining_amount / remaining_terms_count)
        return {
            "student_id": normalized_student_id,
            "course": str(student["course"]),
            "term": int(term),
            "recommended_amount": recommended_amount,
            "total_fees": total_fees,
            "remaining_amount": remaining_amount,
            "remaining_terms": sorted(list(REQUIRED_FEE_TERMS - paid_terms)),
        }


@app.get("/api/students/next-id")
def get_next_student_id() -> dict[str, str]:
    with get_connection() as connection:
        return {"student_id": generate_next_student_id(connection)}


@app.post("/api/students")
def create_student(payload: StudentCreate) -> dict[str, str | int | float]:
    full_name = str(payload.full_name or "").strip()
    email = str(payload.email or "").strip()
    phone = str(payload.phone or "").strip()
    course = str(payload.course or "").strip()
    timings = str(payload.timings or "").strip()
    qualification = str(payload.qualification or "").strip()
    raw_mode = str(payload.mode or "").strip()
    mode = _normalize_student_mode(raw_mode) if raw_mode else "Offline"
    total_fees = _to_whole_amount(payload.total_fees)
    fees_paid = _to_whole_amount(payload.fees_paid)
    term_fees = int(payload.term_fees)
    number_of_terms = int(payload.number_of_terms)
    address = str(payload.address or "").strip()

    with get_connection() as connection:
        course_plan = _fetch_course_plan_by_name(connection, course)
        if course_plan:
            total_fees = _to_whole_amount(course_plan["total_fees"])
            course = str(course_plan["course_name"])

        if fees_paid > total_fees:
            raise HTTPException(status_code=400, detail="Fees paid cannot be greater than total fees.")

        student_id = payload.student_id.strip().upper() if payload.student_id else ""
        if not student_id:
            student_id = generate_next_student_id(connection)

        try:
            cursor = connection.execute(
                """
                INSERT INTO students (
                    student_id, full_name, email, phone, course, timings, qualification, mode, total_fees, fees_paid, term_fees, number_of_terms, address
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    student_id,
                    full_name,
                    email,
                    phone,
                    course,
                    timings,
                    qualification,
                    mode,
                    total_fees,
                    fees_paid,
                    term_fees,
                    number_of_terms,
                    address,
                ),
            )
            connection.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="Student ID already exists.") from exc

    return {
        "id": int(cursor.lastrowid),
        "student_id": student_id,
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "course": course,
        "timings": timings,
        "qualification": qualification,
        "mode": mode,
        "total_fees": total_fees,
        "fees_paid": fees_paid,
        "term_fees": term_fees,
        "number_of_terms": number_of_terms,
        "address": address,
    }


@app.put("/api/students/{student_id}")
def update_student(student_id: str, payload: StudentUpdate) -> dict[str, str | int | float]:
    normalized_student_id = student_id.strip().upper()
    if not normalized_student_id:
        raise HTTPException(status_code=400, detail="Student ID is required.")

    full_name = str(payload.full_name or "").strip()
    email = str(payload.email or "").strip()
    phone = str(payload.phone or "").strip()
    course = str(payload.course or "").strip()
    timings = str(payload.timings or "").strip()
    qualification = str(payload.qualification or "").strip()
    raw_mode = str(payload.mode or "").strip()
    total_fees = _to_whole_amount(payload.total_fees)
    fees_paid = _to_whole_amount(payload.fees_paid)
    term_fees = int(payload.term_fees)
    number_of_terms = int(payload.number_of_terms) if payload.number_of_terms is not None else None
    address = str(payload.address or "").strip()

    with get_connection() as connection:
        course_plan = _fetch_course_plan_by_name(connection, course)
        if course_plan:
            total_fees = _to_whole_amount(course_plan["total_fees"])
            course = str(course_plan["course_name"])

        if fees_paid > total_fees:
            raise HTTPException(status_code=400, detail="Fees paid cannot be greater than total fees.")

        existing = connection.execute(
            "SELECT number_of_terms, mode FROM students WHERE student_id = ?",
            (normalized_student_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Student not found.")

        resolved_mode = (
            _normalize_student_mode(raw_mode)
            if raw_mode
            else (
                str(existing["mode"]).strip()
                if existing["mode"] is not None and str(existing["mode"]).strip()
                else "Offline"
            )
        )

        resolved_number_of_terms = (
            number_of_terms
            if number_of_terms is not None
            else (
                int(existing["number_of_terms"])
                if existing["number_of_terms"] is not None
                else 4
            )
        )

        connection.execute(
            """
            UPDATE students
            SET full_name = ?, email = ?, phone = ?, course = ?, timings = ?, qualification = ?, mode = ?, total_fees = ?, fees_paid = ?, term_fees = ?, number_of_terms = ?, address = ?
            WHERE student_id = ?
            """,
            (
                full_name,
                email,
                phone,
                course,
                timings,
                qualification,
                resolved_mode,
                total_fees,
                fees_paid,
                term_fees,
                resolved_number_of_terms,
                address,
                normalized_student_id,
            ),
        )
        connection.commit()

    return {
        "student_id": normalized_student_id,
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "course": course,
        "timings": timings,
        "qualification": qualification,
        "mode": resolved_mode,
        "total_fees": total_fees,
        "fees_paid": fees_paid,
        "term_fees": term_fees,
        "number_of_terms": resolved_number_of_terms,
        "address": address,
    }


@app.delete("/api/students/{student_id}")
def delete_student(student_id: str) -> dict[str, Any]:
    normalized_student_id = student_id.strip().upper()
    if not normalized_student_id:
        raise HTTPException(status_code=400, detail="Student ID is required.")

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT 1 FROM students WHERE student_id = ?",
            (normalized_student_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Student not found.")

        fee_count_row = connection.execute(
            "SELECT COUNT(1) AS count FROM fees WHERE student_id = ?",
            (normalized_student_id,),
        ).fetchone()
        deleted_fees = int(fee_count_row["count"]) if fee_count_row else 0

        certificate_row = connection.execute(
            "SELECT certificate_file FROM certificate_records WHERE student_id = ?",
            (normalized_student_id,),
        ).fetchone()
        certificate_file = str(certificate_row["certificate_file"]) if certificate_row else ""
        if certificate_file:
            certificate_path = BASE_DIR / certificate_file
            if certificate_path.exists():
                certificate_path.unlink()

        connection.execute("DELETE FROM fees WHERE student_id = ?", (normalized_student_id,))
        connection.execute("DELETE FROM certificate_records WHERE student_id = ?", (normalized_student_id,))
        connection.execute("DELETE FROM students WHERE student_id = ?", (normalized_student_id,))
        connection.commit()

    return {
        "student_id": normalized_student_id,
        "deleted_fees": deleted_fees,
        "message": "Student deleted successfully.",
    }


@app.get("/api/students")
def list_students(
    student_id: str | None = None,
    name: str | None = None,
    course: str | None = None,
    join_month: Annotated[int | None, Query(ge=1, le=12)] = None,
    join_year: Annotated[int | None, Query(ge=1900, le=2100)] = None,
) -> dict[str, list[dict[str, Any]]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    if student_id:
        where_clauses.append("UPPER(s.student_id) LIKE ?")
        params.append(f"%{student_id.strip().upper()}%")

    if name:
        where_clauses.append("LOWER(s.full_name) LIKE ?")
        params.append(f"%{name.strip().lower()}%")

    if course:
        where_clauses.append("LOWER(s.course) LIKE ?")
        params.append(f"%{course.strip().lower()}%")

    if join_month is not None:
        where_clauses.append("CAST(strftime('%m', s.created_at) AS INTEGER) = ?")
        params.append(int(join_month))

    if join_year is not None:
        where_clauses.append("CAST(strftime('%Y', s.created_at) AS INTEGER) = ?")
        params.append(int(join_year))

    where_sql = " AND ".join(where_clauses)
    base_query = """
        SELECT
            s.id,
            s.student_id,
            s.full_name,
            s.email,
            s.phone,
            s.course,
            s.timings,
            s.qualification,
            s.mode,
            s.total_fees,
            s.fees_paid,
            s.term_fees,
            s.number_of_terms,
            s.address,
            s.created_at,
            c.id AS course_plan_id,
            c.total_fees AS course_plan_total_fees,
            c.duration AS course_plan_duration
        FROM students s
        LEFT JOIN course_fee_plans c ON LOWER(c.course_name) = LOWER(s.course)
    """
    if where_sql:
        base_query += f" WHERE {where_sql}"
    base_query += " ORDER BY datetime(s.created_at) DESC, s.id DESC"

    with get_connection() as connection:
        student_rows = connection.execute(base_query, params).fetchall()
        if not student_rows:
            return {"students": []}

        student_ids = [str(row["student_id"]) for row in student_rows]
        placeholders = ", ".join("?" for _ in student_ids)
        fee_rows = connection.execute(
            f"""
            SELECT id, receipt_number, student_id, term, amount, payment_date, created_at
            FROM fees
            WHERE student_id IN ({placeholders})
            ORDER BY date(payment_date) DESC, id DESC
            """,
            student_ids,
        ).fetchall()

    fees_by_student: dict[str, list[dict[str, Any]]] = {}
    for fee in fee_rows:
        sid = str(fee["student_id"])
        fees_by_student.setdefault(sid, []).append(
            {
                "id": int(fee["id"]),
                "receipt_number": str(fee["receipt_number"]),
                "student_id": sid,
                "term": int(fee["term"]),
                "amount": _to_whole_amount(fee["amount"]),
                "payment_date": str(fee["payment_date"]),
                "created_at": str(fee["created_at"]),
            }
        )

    students: list[dict[str, Any]] = []
    for row in student_rows:
        sid = str(row["student_id"])
        fees = fees_by_student.get(sid, [])
        fees_paid_from_records = round(sum(float(item["amount"]) for item in fees), 2)
        students.append(
            {
                "id": int(row["id"]),
                "student_id": sid,
                "full_name": str(row["full_name"]),
                "email": str(row["email"]),
                "phone": str(row["phone"]),
                "course": str(row["course"]),
                "timings": str(row["timings"]),
                "qualification": str(row["qualification"]),
                "mode": str(row["mode"]),
                "course_duration": str(row["course_plan_duration"]) if row["course_plan_duration"] else "",
                "total_fees": _to_whole_amount(row["total_fees"]),
                "fees_paid": _to_whole_amount(row["fees_paid"]),
                "term_fees": float(row["term_fees"]),
                "number_of_terms": int(row["number_of_terms"]) if row["number_of_terms"] is not None else 4,
                "course_total_fees": _to_whole_amount(row["course_plan_total_fees"]) if row["course_plan_total_fees"] is not None else None,
                "effective_total_fees": (
                    _to_whole_amount(row["course_plan_total_fees"])
                    if row["course_plan_id"] is not None
                    else _to_whole_amount(row["total_fees"])
                ),
                "address": str(row["address"]),
                "created_at": str(row["created_at"]),
                "joining_date": str(row["created_at"]).split(" ")[0],
                "fees": fees,
                "fees_paid_from_records": _to_whole_amount(fees_paid_from_records),
            }
        )

    return {"students": students}


@app.get("/api/certificates/eligible")
def list_certificate_eligible_students(
    student_id: str | None = None,
    name: str | None = None,
    course: str | None = None,
) -> dict[str, list[dict[str, Any]]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    if student_id:
        where_clauses.append("UPPER(s.student_id) LIKE ?")
        params.append(f"%{student_id.strip().upper()}%")

    if name:
        where_clauses.append("LOWER(s.full_name) LIKE ?")
        params.append(f"%{name.strip().lower()}%")

    if course:
        where_clauses.append("LOWER(s.course) LIKE ?")
        params.append(f"%{course.strip().lower()}%")

    where_sql = ""
    if where_clauses:
        where_sql = "WHERE " + " AND ".join(where_clauses)

    with get_connection() as connection:
        rows = connection.execute(
            f"""
            SELECT
                s.id,
                s.student_id,
                s.full_name,
                s.email,
                s.phone,
                s.course,
                s.address,
                s.created_at,
                COUNT(DISTINCT CASE WHEN f.term BETWEEN 1 AND 4 THEN f.term END) AS paid_terms_count,
                COUNT(1) AS fee_receipts_count,
                ROUND(COALESCE(SUM(f.amount), 0), 2) AS total_paid,
                ROUND(COALESCE(c.total_fees, s.total_fees), 2) AS required_total_fees,
                MIN(date(f.payment_date)) AS first_payment_date,
                MAX(date(f.payment_date)) AS last_payment_date,
                cr.certificate_file,
                cr.generated_at,
                cr.emailed_at,
                cr.last_email_status,
                cr.last_email_message
            FROM students s
            INNER JOIN fees f ON f.student_id = s.student_id
            LEFT JOIN course_fee_plans c ON LOWER(c.course_name) = LOWER(s.course)
            LEFT JOIN certificate_records cr ON cr.student_id = s.student_id
            {where_sql}
            GROUP BY
                s.id, s.student_id, s.full_name, s.email, s.phone, s.course, s.address, s.created_at, s.total_fees, c.total_fees,
                cr.certificate_file, cr.generated_at, cr.emailed_at, cr.last_email_status, cr.last_email_message
            HAVING ROUND(COALESCE(SUM(f.amount), 0), 2) >= ROUND(COALESCE(c.total_fees, s.total_fees), 2)
            ORDER BY last_payment_date DESC, s.id DESC
            """,
            params,
        ).fetchall()

    eligible_students: list[dict[str, Any]] = []
    for row in rows:
        sid = str(row["student_id"])
        generated_at = str(row["generated_at"]) if row["generated_at"] else ""
        emailed_at = str(row["emailed_at"]) if row["emailed_at"] else ""
        eligible_students.append(
            {
                "id": int(row["id"]),
                "student_id": sid,
                "full_name": str(row["full_name"]),
                "email": str(row["email"]),
                "phone": str(row["phone"]),
                "course": str(row["course"]),
                "address": str(row["address"]),
                "created_at": str(row["created_at"]),
                "joining_date": str(row["created_at"]).split(" ")[0],
                "paid_terms_count": int(row["paid_terms_count"]),
                "fee_receipts_count": int(row["fee_receipts_count"]),
                "required_terms_count": len(REQUIRED_FEE_TERMS),
                "total_paid": _to_whole_amount(row["total_paid"]),
                "required_total_fees": _to_whole_amount(row["required_total_fees"]),
                "first_payment_date": str(row["first_payment_date"]) if row["first_payment_date"] else "",
                "last_payment_date": str(row["last_payment_date"]) if row["last_payment_date"] else "",
                "certificate_generated": bool(generated_at),
                "certificate_generated_at": generated_at,
                "certificate_download_url": f"/api/certificates/{sid}/download" if generated_at else "",
                "mail_sent": bool(emailed_at),
                "mail_sent_at": emailed_at,
                "mail_status": str(row["last_email_status"]) if row["last_email_status"] else "",
                "mail_message": str(row["last_email_message"]) if row["last_email_message"] else "",
            }
        )

    return {"eligible_students": eligible_students}


@app.post("/api/certificates/{student_id}/generate")
def generate_certificate(student_id: str) -> dict[str, Any]:
    normalized_student_id = student_id.strip().upper()
    if not normalized_student_id:
        raise HTTPException(status_code=400, detail="Student ID is required.")

    with get_connection() as connection:
        candidate = _fetch_certificate_candidate(connection, normalized_student_id)
        if not candidate:
            raise HTTPException(
                status_code=404,
                detail="Student is not eligible for certificate. Ensure total paid fees cover total course fees.",
            )

        _, relative_path, generated_at = _write_certificate_file(candidate)

        connection.execute(
            """
            INSERT INTO certificate_records (
                student_id, certificate_file, generated_at, emailed_at, last_email_status, last_email_message, updated_at
            )
            VALUES (?, ?, ?, NULL, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(student_id) DO UPDATE SET
                certificate_file = excluded.certificate_file,
                generated_at = excluded.generated_at,
                last_email_status = excluded.last_email_status,
                last_email_message = excluded.last_email_message,
                updated_at = CURRENT_TIMESTAMP
            """,
            (
                normalized_student_id,
                relative_path,
                generated_at,
                "generated",
                "Certificate generated successfully.",
            ),
        )
        connection.commit()

    return {
        "student_id": normalized_student_id,
        "generated_at": generated_at,
        "download_url": f"/api/certificates/{normalized_student_id}/download",
        "message": "Certificate generated successfully.",
    }


@app.get("/api/certificates/{student_id}/download")
def download_certificate(student_id: str) -> FileResponse:
    normalized_student_id = student_id.strip().upper()
    if not normalized_student_id:
        raise HTTPException(status_code=400, detail="Student ID is required.")

    with get_connection() as connection:
        row = connection.execute(
            "SELECT certificate_file FROM certificate_records WHERE student_id = ?",
            (normalized_student_id,),
        ).fetchone()

    if not row:
        raise HTTPException(status_code=404, detail="Certificate not generated for this student.")

    certificate_file = str(row["certificate_file"])
    certificate_path = BASE_DIR / certificate_file
    if not certificate_path.exists():
        raise HTTPException(status_code=404, detail="Generated certificate file not found.")

    return FileResponse(
        certificate_path,
        media_type="text/html",
        filename=certificate_path.name,
    )


@app.post("/api/certificates/{student_id}/send-email")
def send_certificate_email(student_id: str) -> dict[str, Any]:
    normalized_student_id = student_id.strip().upper()
    if not normalized_student_id:
        raise HTTPException(status_code=400, detail="Student ID is required.")

    with get_connection() as connection:
        candidate = _fetch_certificate_candidate(connection, normalized_student_id)
        if not candidate:
            raise HTTPException(
                status_code=404,
                detail="Student is not eligible for certificate. Ensure total paid fees cover total course fees.",
            )

        recipient_email = str(candidate["email"]).strip()
        if not recipient_email:
            raise HTTPException(status_code=400, detail="Student email is missing.")

        certificate_file = str(candidate["certificate_file"]) if candidate["certificate_file"] else ""
        generated_at = str(candidate["generated_at"]) if candidate["generated_at"] else ""
        if not certificate_file or not generated_at:
            raise HTTPException(
                status_code=400,
                detail="Certificate not generated. Generate certificate first.",
            )

        certificate_path = BASE_DIR / certificate_file
        if not certificate_path.exists():
            raise HTTPException(status_code=404, detail="Generated certificate file not found.")

        try:
            simulated, status_message = _send_certificate_email(
                student_name=str(candidate["full_name"]),
                recipient_email=recipient_email,
                certificate_path=certificate_path,
            )
        except Exception as exc:
            error_message = str(exc)
            connection.execute(
                """
                INSERT INTO certificate_records (
                    student_id, certificate_file, generated_at, last_email_status, last_email_message, updated_at
                )
                VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(student_id) DO UPDATE SET
                    last_email_status = excluded.last_email_status,
                    last_email_message = excluded.last_email_message,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    normalized_student_id,
                    certificate_file,
                    generated_at,
                    "failed",
                    error_message,
                ),
            )
            connection.commit()
            raise HTTPException(status_code=500, detail=f"Failed to send email: {error_message}") from exc

        mailed_at = _current_timestamp()
        status_value = "simulated" if simulated else "sent"
        connection.execute(
            """
            INSERT INTO certificate_records (
                student_id, certificate_file, generated_at, emailed_at, last_email_status, last_email_message, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(student_id) DO UPDATE SET
                emailed_at = excluded.emailed_at,
                last_email_status = excluded.last_email_status,
                last_email_message = excluded.last_email_message,
                updated_at = CURRENT_TIMESTAMP
            """,
            (
                normalized_student_id,
                certificate_file,
                generated_at,
                mailed_at,
                status_value,
                status_message,
            ),
        )
        connection.commit()

    return {
        "student_id": normalized_student_id,
        "email": recipient_email,
        "mail_sent": True,
        "mail_sent_at": mailed_at,
        "simulated": simulated,
        "message": status_message,
    }


@app.get("/api/fees/next-receipt")
def get_next_receipt_number() -> dict[str, str]:
    with get_connection() as connection:
        return {"receipt_number": generate_next_receipt_number(connection)}


@app.post("/api/fees")
def create_fee(payload: FeeCreate) -> dict[str, str | int | float]:
    student_id = payload.student_id.strip().upper()
    if not student_id:
        raise HTTPException(status_code=400, detail="Student ID is required.")

    term_email_status = "Term payment email not attempted."

    with get_connection() as connection:
        student_row = _fetch_student_contact(
            connection,
            student_id,
        )
        if not student_row:
            raise HTTPException(status_code=404, detail="Student not found. Save student first.")

        paid_terms_before = _fetch_paid_terms(connection, student_id)

        receipt_number = payload.receipt_number.strip().upper() if payload.receipt_number else ""
        if not receipt_number:
            receipt_number = generate_next_receipt_number(connection)

        amount = _to_whole_amount(payload.amount)
        if amount <= 0:
            raise HTTPException(status_code=400, detail="Fee amount must be greater than 0.")

        try:
            cursor = connection.execute(
                """
                INSERT INTO fees (receipt_number, student_id, term, amount, payment_date)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    receipt_number,
                    student_id,
                    int(payload.term),
                    amount,
                    payload.payment_date.isoformat(),
                ),
            )
            connection.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="Receipt number already exists.") from exc

        term_email_status = _send_term_paid_notification_best_effort(
            connection,
            student_id,
            int(payload.term),
            paid_terms_before,
        )

    return {
        "id": int(cursor.lastrowid),
        "receipt_number": receipt_number,
        "student_id": student_id,
        "term": int(payload.term),
        "amount": amount,
        "payment_date": payload.payment_date.isoformat(),
        "term_email_status": term_email_status,
    }


@app.put("/api/fees/{receipt_number}")
def update_fee(receipt_number: str, payload: FeeUpdate) -> dict[str, str | int | float]:
    normalized_receipt = receipt_number.strip().upper()
    if not normalized_receipt:
        raise HTTPException(status_code=400, detail="Receipt number is required.")

    amount = _to_whole_amount(payload.amount)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Fee amount must be greater than 0.")

    term_email_status = "Term payment email not attempted."

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT student_id FROM fees WHERE receipt_number = ?",
            (normalized_receipt,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Fee record not found.")

        student_id = str(existing["student_id"])
        paid_terms_before = _fetch_paid_terms(connection, student_id)

        connection.execute(
            """
            UPDATE fees
            SET term = ?, amount = ?, payment_date = ?
            WHERE receipt_number = ?
            """,
            (
                int(payload.term),
                amount,
                payload.payment_date.isoformat(),
                normalized_receipt,
            ),
        )
        connection.commit()

        term_email_status = _send_term_paid_notification_best_effort(
            connection,
            student_id,
            int(payload.term),
            paid_terms_before,
        )

    return {
        "receipt_number": normalized_receipt,
        "student_id": student_id,
        "term": int(payload.term),
        "amount": amount,
        "payment_date": payload.payment_date.isoformat(),
        "term_email_status": term_email_status,
    }


@app.get("/api/trainers/next-id")
def get_next_trainer_id() -> dict[str, str]:
    with get_connection() as connection:
        return {"trainer_id": generate_next_trainer_id(connection)}


@app.get("/api/trainers/salaries/next-voucher")
def get_next_salary_voucher() -> dict[str, str]:
    with get_connection() as connection:
        return {"voucher_number": generate_next_salary_voucher(connection)}


@app.post("/api/trainers")
def create_trainer(payload: TrainerCreate) -> dict[str, Any]:
    full_name = str(payload.full_name or "").strip()
    email = str(payload.email or "").strip()
    phone = str(payload.phone or "").strip()
    specialization_list = _parse_specialization_list(payload.specialization)
    specialization = _serialize_specialization_list(specialization_list)
    raw_mode = str(payload.mode or "").strip()
    mode = _normalize_trainer_mode(raw_mode) if raw_mode else "Offline"
    address = str(payload.address or "").strip()

    with get_connection() as connection:
        trainer_id = payload.trainer_id.strip().upper() if payload.trainer_id else ""
        if not trainer_id:
            trainer_id = generate_next_trainer_id(connection)

        try:
            cursor = connection.execute(
                """
                INSERT INTO trainers (trainer_id, full_name, email, phone, specialization, mode, address)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (trainer_id, full_name, email, phone, specialization, mode, address),
            )
            connection.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="Trainer ID already exists.") from exc

    return {
        "id": int(cursor.lastrowid),
        "trainer_id": trainer_id,
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "specialization": specialization,
        "specialization_list": specialization_list,
        "mode": mode,
        "address": address,
    }


@app.put("/api/trainers/{trainer_id}")
def update_trainer(trainer_id: str, payload: TrainerUpdate) -> dict[str, Any]:
    normalized_trainer_id = trainer_id.strip().upper()
    if not normalized_trainer_id:
        raise HTTPException(status_code=400, detail="Trainer ID is required.")

    full_name = str(payload.full_name or "").strip()
    email = str(payload.email or "").strip()
    phone = str(payload.phone or "").strip()
    specialization_list = _parse_specialization_list(payload.specialization)
    specialization = _serialize_specialization_list(specialization_list)
    raw_mode = str(payload.mode or "").strip()
    address = str(payload.address or "").strip()

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT mode FROM trainers WHERE trainer_id = ?",
            (normalized_trainer_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Trainer not found.")

        resolved_mode = (
            _normalize_trainer_mode(raw_mode)
            if raw_mode
            else (
                str(existing["mode"]).strip()
                if existing["mode"] is not None and str(existing["mode"]).strip()
                else "Offline"
            )
        )

        connection.execute(
            """
            UPDATE trainers
            SET full_name = ?, email = ?, phone = ?, specialization = ?, mode = ?, address = ?
            WHERE trainer_id = ?
            """,
            (full_name, email, phone, specialization, resolved_mode, address, normalized_trainer_id),
        )
        connection.commit()

    return {
        "trainer_id": normalized_trainer_id,
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "specialization": specialization,
        "specialization_list": specialization_list,
        "mode": resolved_mode,
        "address": address,
    }


@app.delete("/api/trainers/{trainer_id}")
def delete_trainer(trainer_id: str) -> dict[str, Any]:
    normalized_trainer_id = trainer_id.strip().upper()
    if not normalized_trainer_id:
        raise HTTPException(status_code=400, detail="Trainer ID is required.")

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT 1 FROM trainers WHERE trainer_id = ?",
            (normalized_trainer_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Trainer not found.")

        salary_count_row = connection.execute(
            "SELECT COUNT(1) AS count FROM trainer_salaries WHERE trainer_id = ?",
            (normalized_trainer_id,),
        ).fetchone()
        deleted_salaries = int(salary_count_row["count"]) if salary_count_row else 0

        connection.execute("DELETE FROM trainer_salaries WHERE trainer_id = ?", (normalized_trainer_id,))
        connection.execute("DELETE FROM trainers WHERE trainer_id = ?", (normalized_trainer_id,))
        connection.commit()

    return {
        "trainer_id": normalized_trainer_id,
        "deleted_salaries": deleted_salaries,
        "message": "Trainer deleted successfully.",
    }


@app.get("/api/trainers")
def list_trainers(
    trainer_id: str | None = None,
    name: str | None = None,
    specialization: str | None = None,
    mode: str | None = None,
    join_month: Annotated[int | None, Query(ge=1, le=12)] = None,
    join_year: Annotated[int | None, Query(ge=1900, le=2100)] = None,
) -> dict[str, list[dict[str, Any]]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    if trainer_id:
        where_clauses.append("UPPER(trainer_id) LIKE ?")
        params.append(f"%{trainer_id.strip().upper()}%")

    if name:
        where_clauses.append("LOWER(full_name) LIKE ?")
        params.append(f"%{name.strip().lower()}%")

    if specialization:
        where_clauses.append("LOWER(specialization) LIKE ?")
        params.append(f"%{specialization.strip().lower()}%")

    if mode:
        where_clauses.append("LOWER(mode) = ?")
        params.append(_normalize_trainer_mode(mode).lower())

    if join_month is not None:
        where_clauses.append("CAST(strftime('%m', created_at) AS INTEGER) = ?")
        params.append(int(join_month))

    if join_year is not None:
        where_clauses.append("CAST(strftime('%Y', created_at) AS INTEGER) = ?")
        params.append(int(join_year))

    where_sql = " AND ".join(where_clauses)
    base_query = """
        SELECT id, trainer_id, full_name, email, phone, specialization, mode, address, created_at
        FROM trainers
    """
    if where_sql:
        base_query += f" WHERE {where_sql}"
    base_query += " ORDER BY datetime(created_at) DESC, id DESC"

    with get_connection() as connection:
        trainer_rows = connection.execute(base_query, params).fetchall()
        if not trainer_rows:
            return {"trainers": []}

        trainer_ids = [str(row["trainer_id"]) for row in trainer_rows]
        placeholders = ", ".join("?" for _ in trainer_ids)
        salary_rows = connection.execute(
            f"""
            SELECT id, voucher_number, trainer_id, salary_month, amount, paid_date, created_at
            FROM trainer_salaries
            WHERE trainer_id IN ({placeholders})
            ORDER BY salary_month DESC, id DESC
            """,
            trainer_ids,
        ).fetchall()

    salaries_by_trainer: dict[str, list[dict[str, Any]]] = {}
    for salary in salary_rows:
        tid = str(salary["trainer_id"])
        salaries_by_trainer.setdefault(tid, []).append(
            {
                "id": int(salary["id"]),
                "voucher_number": str(salary["voucher_number"]),
                "trainer_id": tid,
                "salary_month": str(salary["salary_month"]),
                "amount": float(salary["amount"]),
                "paid_date": str(salary["paid_date"]),
                "created_at": str(salary["created_at"]),
            }
        )

    trainers: list[dict[str, Any]] = []
    for row in trainer_rows:
        tid = str(row["trainer_id"])
        salaries = salaries_by_trainer.get(tid, [])
        total_salary = round(sum(float(item["amount"]) for item in salaries), 2)
        specialization_list = _parse_specialization_list(str(row["specialization"]))
        trainers.append(
            {
                "id": int(row["id"]),
                "trainer_id": tid,
                "full_name": str(row["full_name"]),
                "email": str(row["email"]),
                "phone": str(row["phone"]),
                "specialization": _serialize_specialization_list(specialization_list),
                "specialization_list": specialization_list,
                "mode": str(row["mode"]),
                "address": str(row["address"]),
                "created_at": str(row["created_at"]),
                "joining_date": str(row["created_at"]).split(" ")[0],
                "salaries": salaries,
                "total_salary": total_salary,
            }
        )

    return {"trainers": trainers}


@app.post("/api/trainers/salaries")
def create_trainer_salary(payload: TrainerSalaryCreate) -> dict[str, str | int | float]:
    trainer_id = payload.trainer_id.strip().upper()
    salary_month = payload.salary_month.strip()
    if not trainer_id:
        raise HTTPException(status_code=400, detail="Trainer ID is required.")

    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", salary_month):
        raise HTTPException(status_code=400, detail="Salary month must be in YYYY-MM format.")

    with get_connection() as connection:
        trainer_exists = connection.execute(
            "SELECT 1 FROM trainers WHERE trainer_id = ?",
            (trainer_id,),
        ).fetchone()
        if not trainer_exists:
            raise HTTPException(status_code=404, detail="Trainer not found. Save trainer first.")

        voucher_number = payload.voucher_number.strip().upper() if payload.voucher_number else ""
        if not voucher_number:
            voucher_number = generate_next_salary_voucher(connection)

        try:
            cursor = connection.execute(
                """
                INSERT INTO trainer_salaries (voucher_number, trainer_id, salary_month, amount, paid_date)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    voucher_number,
                    trainer_id,
                    salary_month,
                    float(payload.amount),
                    payload.paid_date.isoformat(),
                ),
            )
            connection.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="Salary voucher already exists.") from exc

    return {
        "id": int(cursor.lastrowid),
        "voucher_number": voucher_number,
        "trainer_id": trainer_id,
        "salary_month": salary_month,
        "amount": float(payload.amount),
        "paid_date": payload.paid_date.isoformat(),
    }


@app.put("/api/trainers/salaries/{voucher_number}")
def update_trainer_salary(voucher_number: str, payload: TrainerSalaryUpdate) -> dict[str, str | int | float]:
    normalized_voucher = voucher_number.strip().upper()
    salary_month = payload.salary_month.strip()
    if not normalized_voucher:
        raise HTTPException(status_code=400, detail="Salary voucher is required.")

    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", salary_month):
        raise HTTPException(status_code=400, detail="Salary month must be in YYYY-MM format.")

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT trainer_id FROM trainer_salaries WHERE voucher_number = ?",
            (normalized_voucher,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Salary record not found.")

        connection.execute(
            """
            UPDATE trainer_salaries
            SET salary_month = ?, amount = ?, paid_date = ?
            WHERE voucher_number = ?
            """,
            (
                salary_month,
                float(payload.amount),
                payload.paid_date.isoformat(),
                normalized_voucher,
            ),
        )
        connection.commit()

    return {
        "voucher_number": normalized_voucher,
        "trainer_id": str(existing["trainer_id"]),
        "salary_month": salary_month,
        "amount": float(payload.amount),
        "paid_date": payload.paid_date.isoformat(),
    }


@app.get("/api/staff/next-id")
def get_next_staff_id() -> dict[str, str]:
    with get_connection() as connection:
        return {"staff_id": generate_next_staff_id(connection)}


@app.get("/api/staff/salaries/next-voucher")
def get_next_staff_salary_voucher() -> dict[str, str]:
    with get_connection() as connection:
        return {"voucher_number": generate_next_staff_salary_voucher(connection)}


@app.post("/api/staff")
def create_staff(payload: StaffCreate) -> dict[str, str | int]:
    full_name = str(payload.full_name or "").strip()
    email = str(payload.email or "").strip()
    phone = str(payload.phone or "").strip()
    designation = str(payload.designation or "").strip()
    address = str(payload.address or "").strip()

    with get_connection() as connection:
        staff_id = payload.staff_id.strip().upper() if payload.staff_id else ""
        if not staff_id:
            staff_id = generate_next_staff_id(connection)

        try:
            cursor = connection.execute(
                """
                INSERT INTO staff (staff_id, full_name, email, phone, designation, address)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (staff_id, full_name, email, phone, designation, address),
            )
            connection.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="Staff ID already exists.") from exc

    return {
        "id": int(cursor.lastrowid),
        "staff_id": staff_id,
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "designation": designation,
        "address": address,
    }


@app.put("/api/staff/{staff_id}")
def update_staff(staff_id: str, payload: StaffUpdate) -> dict[str, str]:
    normalized_staff_id = staff_id.strip().upper()
    if not normalized_staff_id:
        raise HTTPException(status_code=400, detail="Staff ID is required.")

    full_name = str(payload.full_name or "").strip()
    email = str(payload.email or "").strip()
    phone = str(payload.phone or "").strip()
    designation = str(payload.designation or "").strip()
    address = str(payload.address or "").strip()

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT 1 FROM staff WHERE staff_id = ?",
            (normalized_staff_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Staff not found.")

        connection.execute(
            """
            UPDATE staff
            SET full_name = ?, email = ?, phone = ?, designation = ?, address = ?
            WHERE staff_id = ?
            """,
            (full_name, email, phone, designation, address, normalized_staff_id),
        )
        connection.commit()

    return {
        "staff_id": normalized_staff_id,
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "designation": designation,
        "address": address,
    }


@app.delete("/api/staff/{staff_id}")
def delete_staff(staff_id: str) -> dict[str, Any]:
    normalized_staff_id = staff_id.strip().upper()
    if not normalized_staff_id:
        raise HTTPException(status_code=400, detail="Staff ID is required.")

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT 1 FROM staff WHERE staff_id = ?",
            (normalized_staff_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Staff not found.")

        salary_count_row = connection.execute(
            "SELECT COUNT(1) AS count FROM staff_salaries WHERE staff_id = ?",
            (normalized_staff_id,),
        ).fetchone()
        deleted_salaries = int(salary_count_row["count"]) if salary_count_row else 0

        connection.execute("DELETE FROM staff_salaries WHERE staff_id = ?", (normalized_staff_id,))
        connection.execute("DELETE FROM staff WHERE staff_id = ?", (normalized_staff_id,))
        connection.commit()

    return {
        "staff_id": normalized_staff_id,
        "deleted_salaries": deleted_salaries,
        "message": "Staff deleted successfully.",
    }


@app.get("/api/staff")
def list_staff(
    staff_id: str | None = None,
    name: str | None = None,
    designation: str | None = None,
    join_month: Annotated[int | None, Query(ge=1, le=12)] = None,
    join_year: Annotated[int | None, Query(ge=1900, le=2100)] = None,
) -> dict[str, list[dict[str, Any]]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    if staff_id:
        where_clauses.append("UPPER(staff_id) LIKE ?")
        params.append(f"%{staff_id.strip().upper()}%")

    if name:
        where_clauses.append("LOWER(full_name) LIKE ?")
        params.append(f"%{name.strip().lower()}%")

    if designation:
        where_clauses.append("LOWER(designation) LIKE ?")
        params.append(f"%{designation.strip().lower()}%")

    if join_month is not None:
        where_clauses.append("CAST(strftime('%m', created_at) AS INTEGER) = ?")
        params.append(int(join_month))

    if join_year is not None:
        where_clauses.append("CAST(strftime('%Y', created_at) AS INTEGER) = ?")
        params.append(int(join_year))

    where_sql = " AND ".join(where_clauses)
    base_query = """
        SELECT id, staff_id, full_name, email, phone, designation, address, created_at
        FROM staff
    """
    if where_sql:
        base_query += f" WHERE {where_sql}"
    base_query += " ORDER BY datetime(created_at) DESC, id DESC"

    with get_connection() as connection:
        staff_rows = connection.execute(base_query, params).fetchall()
        if not staff_rows:
            return {"staff": []}

        staff_ids = [str(row["staff_id"]) for row in staff_rows]
        placeholders = ", ".join("?" for _ in staff_ids)
        salary_rows = connection.execute(
            f"""
            SELECT id, voucher_number, staff_id, salary_month, amount, paid_date, created_at
            FROM staff_salaries
            WHERE staff_id IN ({placeholders})
            ORDER BY salary_month DESC, id DESC
            """,
            staff_ids,
        ).fetchall()

    salaries_by_staff: dict[str, list[dict[str, Any]]] = {}
    for salary in salary_rows:
        sid = str(salary["staff_id"])
        salaries_by_staff.setdefault(sid, []).append(
            {
                "id": int(salary["id"]),
                "voucher_number": str(salary["voucher_number"]),
                "staff_id": sid,
                "salary_month": str(salary["salary_month"]),
                "amount": float(salary["amount"]),
                "paid_date": str(salary["paid_date"]),
                "created_at": str(salary["created_at"]),
            }
        )

    staff_list: list[dict[str, Any]] = []
    for row in staff_rows:
        sid = str(row["staff_id"])
        salaries = salaries_by_staff.get(sid, [])
        total_salary = round(sum(float(item["amount"]) for item in salaries), 2)
        staff_list.append(
            {
                "id": int(row["id"]),
                "staff_id": sid,
                "full_name": str(row["full_name"]),
                "email": str(row["email"]),
                "phone": str(row["phone"]),
                "designation": str(row["designation"]),
                "address": str(row["address"]),
                "created_at": str(row["created_at"]),
                "joining_date": str(row["created_at"]).split(" ")[0],
                "salaries": salaries,
                "total_salary": total_salary,
            }
        )

    return {"staff": staff_list}


@app.post("/api/staff/salaries")
def create_staff_salary(payload: StaffSalaryCreate) -> dict[str, str | int | float]:
    staff_id = payload.staff_id.strip().upper()
    salary_month = payload.salary_month.strip()
    if not staff_id:
        raise HTTPException(status_code=400, detail="Staff ID is required.")

    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", salary_month):
        raise HTTPException(status_code=400, detail="Salary month must be in YYYY-MM format.")

    with get_connection() as connection:
        staff_exists = connection.execute(
            "SELECT 1 FROM staff WHERE staff_id = ?",
            (staff_id,),
        ).fetchone()
        if not staff_exists:
            raise HTTPException(status_code=404, detail="Staff not found. Save staff first.")

        voucher_number = payload.voucher_number.strip().upper() if payload.voucher_number else ""
        if not voucher_number:
            voucher_number = generate_next_staff_salary_voucher(connection)

        try:
            cursor = connection.execute(
                """
                INSERT INTO staff_salaries (voucher_number, staff_id, salary_month, amount, paid_date)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    voucher_number,
                    staff_id,
                    salary_month,
                    float(payload.amount),
                    payload.paid_date.isoformat(),
                ),
            )
            connection.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="Salary voucher already exists.") from exc

    return {
        "id": int(cursor.lastrowid),
        "voucher_number": voucher_number,
        "staff_id": staff_id,
        "salary_month": salary_month,
        "amount": float(payload.amount),
        "paid_date": payload.paid_date.isoformat(),
    }


@app.put("/api/staff/salaries/{voucher_number}")
def update_staff_salary(voucher_number: str, payload: StaffSalaryUpdate) -> dict[str, str | int | float]:
    normalized_voucher = voucher_number.strip().upper()
    salary_month = payload.salary_month.strip()
    if not normalized_voucher:
        raise HTTPException(status_code=400, detail="Salary voucher is required.")

    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", salary_month):
        raise HTTPException(status_code=400, detail="Salary month must be in YYYY-MM format.")

    with get_connection() as connection:
        existing = connection.execute(
            "SELECT staff_id FROM staff_salaries WHERE voucher_number = ?",
            (normalized_voucher,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Salary record not found.")

        connection.execute(
            """
            UPDATE staff_salaries
            SET salary_month = ?, amount = ?, paid_date = ?
            WHERE voucher_number = ?
            """,
            (
                salary_month,
                float(payload.amount),
                payload.paid_date.isoformat(),
                normalized_voucher,
            ),
        )
        connection.commit()

    return {
        "voucher_number": normalized_voucher,
        "staff_id": str(existing["staff_id"]),
        "salary_month": salary_month,
        "amount": float(payload.amount),
        "paid_date": payload.paid_date.isoformat(),
    }


@app.post("/api/students/extract")
async def extract_student_from_image(image: UploadFile = File(...)) -> dict[str, Any]:
    content_type = image.content_type or ""
    if not content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Please upload an image file.")

    raw_bytes = await image.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")

    np_bytes = np.frombuffer(raw_bytes, dtype=np.uint8)
    decoded_image = cv2.imdecode(np_bytes, cv2.IMREAD_COLOR)
    if decoded_image is None:
        raise HTTPException(status_code=400, detail="Invalid image file.")

    openai_result = _extract_with_openai_vision(raw_bytes, content_type)
    if openai_result is not None:
        extracted_text, fields = openai_result
        return {"text": extracted_text, "fields": fields, "engine": "openai_vision"}

    try:
        extracted_text = _extract_with_rapidocr(decoded_image)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"OCR failed: {exc}") from exc

    fields = parse_student_fields(extracted_text)

    return {"text": extracted_text, "fields": fields, "engine": "rapidocr"}


mcp_app = create_mcp_app(
    get_connection=get_connection,
    fetch_mcp_resource_rows=_fetch_mcp_resource_rows,
    list_course_fee_plans=list_course_fee_plans,
)
app.mount("/mcp", mcp_app)
