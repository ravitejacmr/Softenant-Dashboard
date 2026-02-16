from __future__ import annotations

import json
import os
import sqlite3
from datetime import date
from typing import Any, Callable

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response

JsonDict = dict[str, Any]


def create_mcp_app(
    get_connection: Callable[[], sqlite3.Connection],
    fetch_mcp_resource_rows: Callable[[sqlite3.Connection, str, int | None], list[JsonDict]],
    list_course_fee_plans: Callable[[], dict[str, list[JsonDict]]],
) -> FastAPI:
    def _require_mcp_key(
        x_internal_key: str | None = Header(default=None, alias="x-internal-key"),
    ) -> None:
        expected = os.getenv("DASHBOARD_MCP_KEY", "").strip()
        if not expected or x_internal_key != expected:
            raise HTTPException(status_code=401, detail="Unauthorized")

    app = FastAPI(
        title="Softenant Dashboard MCP",
        dependencies=[Depends(_require_mcp_key)],
    )

    server_name = os.getenv("MCP_SERVER_NAME", "softenant-dashboard")
    server_version = os.getenv("MCP_SERVER_VERSION", "1.0.0")

    def _mcp_success(response_id: Any, result: JsonDict) -> JsonDict:
        return {"jsonrpc": "2.0", "id": response_id, "result": result}

    def _mcp_error(response_id: Any, code: int, message: str) -> JsonDict:
        return {
            "jsonrpc": "2.0",
            "id": response_id,
            "error": {"code": code, "message": message},
        }

    def _mcp_initialize(params: JsonDict | None) -> JsonDict:
        client_version = params.get("protocolVersion") if params else None
        protocol_version = client_version or "2024-11-05"
        return {
            "protocolVersion": protocol_version,
            "serverInfo": {"name": server_name, "version": server_version},
            "capabilities": {
                "tools": {"listChanged": False},
                "resources": {"listChanged": False},
            },
        }

    def _students_count() -> JsonDict:
        with get_connection() as connection:
            row = connection.execute("SELECT COUNT(*) AS count FROM students").fetchone()
        return {"count": int(row["count"]) if row and row["count"] is not None else 0}

    def _fees_today_total() -> JsonDict:
        today = date.today().isoformat()
        with get_connection() as connection:
            row = connection.execute(
                "SELECT COALESCE(SUM(amount), 0) AS total FROM fees WHERE date(payment_date) = date(?)",
                (today,),
            ).fetchone()
        total = float(row["total"]) if row and row["total"] is not None else 0.0
        return {"date": today, "total": total}

    def _admissions_recent(limit: int | str | None = 5) -> JsonDict:
        try:
            resolved_limit = int(limit) if limit is not None else 5
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=f"Invalid limit: {exc}") from exc
        resolved_limit = max(1, min(resolved_limit, 1000))
        with get_connection() as connection:
            items = fetch_mcp_resource_rows(connection, "students", resolved_limit)
        return {"items": items, "limit": resolved_limit}

    def _courses_list() -> JsonDict:
        result = list_course_fee_plans()
        return {"items": result.get("courses", [])}

    def _mcp_tools_list() -> JsonDict:
        return {
            "tools": [
                {
                    "name": "students_count",
                    "description": "Return the total number of students.",
                    "inputSchema": {"type": "object", "properties": {}},
                },
                {
                    "name": "fees_today_total",
                    "description": "Return today's total fees amount.",
                    "inputSchema": {"type": "object", "properties": {}},
                },
                {
                    "name": "admissions_recent",
                    "description": "Return the most recent student admissions.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "limit": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": 1000,
                                "default": 5,
                            }
                        },
                    },
                },
                {
                    "name": "courses_list",
                    "description": "Return the list of courses.",
                    "inputSchema": {"type": "object", "properties": {}},
                },
            ]
        }

    def _mcp_resources_list() -> JsonDict:
        resources = []
        for name in ("students", "fees", "courses"):
            resources.append(
                {
                    "uri": f"softenant://{name}",
                    "name": name,
                    "description": f"Softenant {name} dataset",
                    "mimeType": "application/json",
                }
            )
        return {"resources": resources}

    def _mcp_resources_read(params: JsonDict | None) -> JsonDict:
        if not params:
            raise HTTPException(status_code=400, detail="Missing resource parameters.")
        uri = str(params.get("uri", "")).strip()
        resource = str(params.get("resource", "")).strip()
        if uri.startswith("softenant://"):
            resource = uri.replace("softenant://", "", 1)
        if resource not in {"students", "fees", "courses"}:
            raise HTTPException(status_code=400, detail="Unsupported resource.")

        with get_connection() as connection:
            items = fetch_mcp_resource_rows(connection, resource, None)

        text_payload = json.dumps(
            {"resource": resource, "items": items},
            ensure_ascii=False,
        )
        return {
            "contents": [
                {
                    "uri": uri or f"softenant://{resource}",
                    "mimeType": "application/json",
                    "text": text_payload,
                }
            ]
        }

    def _mcp_handle_request(payload: JsonDict) -> JsonDict | None:
        if not isinstance(payload, dict):
            return _mcp_error(None, -32600, "Invalid Request")

        request_id = payload.get("id")
        method = payload.get("method")
        params = payload.get("params")

        if method is None:
            return _mcp_error(request_id, -32600, "Invalid Request")

        try:
            if method == "initialize":
                response = _mcp_success(request_id, _mcp_initialize(params))
            elif method == "ping":
                response = _mcp_success(request_id, {})
            elif method == "tools/list":
                response = _mcp_success(request_id, _mcp_tools_list())
            elif method == "tools/call":
                if not isinstance(params, dict):
                    response = _mcp_error(request_id, -32602, "Invalid params")
                else:
                    tool_name = params.get("name")
                    arguments = params.get("arguments") or {}
                    if tool_name == "students_count":
                        result = _students_count()
                    elif tool_name == "fees_today_total":
                        result = _fees_today_total()
                    elif tool_name == "admissions_recent":
                        limit = arguments.get("limit", 5)
                        result = _admissions_recent(limit=limit)
                    elif tool_name == "courses_list":
                        result = _courses_list()
                    else:
                        return _mcp_error(request_id, -32601, f"Unknown tool: {tool_name}")
                    response = _mcp_success(
                        request_id,
                        {"content": [{"type": "json", "json": result}]},
                    )
            elif method == "resources/list":
                response = _mcp_success(request_id, _mcp_resources_list())
            elif method == "resources/read":
                if not isinstance(params, dict):
                    response = _mcp_error(request_id, -32602, "Invalid params")
                else:
                    response = _mcp_success(request_id, _mcp_resources_read(params))
            elif method == "prompts/list":
                response = _mcp_success(request_id, {"prompts": []})
            else:
                response = _mcp_error(request_id, -32601, f"Method not found: {method}")
        except HTTPException as exc:
            response = _mcp_error(request_id, -32603, str(exc.detail))
        except Exception as exc:
            response = _mcp_error(request_id, -32603, f"Internal error: {exc}")

        if request_id is None:
            return None
        return response

    def _mcp_response(payload: JsonDict | list[JsonDict], accept_header: str) -> Response:
        body = json.dumps(payload, ensure_ascii=False)
        if "text/event-stream" in accept_header.lower():
            return Response(content=f"data: {body}\n\n", media_type="text/event-stream")
        return Response(content=body, media_type="application/json")

    @app.post("/")
    async def mcp_endpoint(request: Request) -> Response:
        try:
            payload = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON: {exc}") from exc

        responses: list[JsonDict] = []
        if isinstance(payload, list):
            for item in payload:
                response_item = _mcp_handle_request(item)
                if response_item is not None:
                    responses.append(response_item)
            if not responses:
                return Response(status_code=204)
            return _mcp_response(responses, request.headers.get("accept", ""))

        response_item = _mcp_handle_request(payload)
        if response_item is None:
            return Response(status_code=204)
        return _mcp_response(response_item, request.headers.get("accept", ""))

    return app
