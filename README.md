# Softenant Dashboard

## Jarvis Integration
Jarvis can access dashboard data through the MCP endpoint:

- URL: `https://dashboard.softenant.com/mcp`
- Auth header: `x-internal-key: $DASHBOARD_MCP_KEY`

Supported MCP tools:
- `students_count`
- `fees_today_total`
- `admissions_recent`
- `courses_list`

Optional resources:
- `softenant://students`
- `softenant://fees`
- `softenant://courses`
