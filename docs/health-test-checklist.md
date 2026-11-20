# Nexto health endpoint test checklist

- [ ] Build passes: `npm.cmd run build`
- [ ] Typecheck passes: `npm.cmd run typecheck`
- [ ] `GET /api/health` returns HTTP 200 when MongoDB is connected.
- [ ] Response contains only `success`, `status`, `database`, and `timestamp` fields.
- [ ] Disconnect MongoDB in a local test environment; endpoint returns HTTP 503.
- [ ] Confirm no credentials, connection strings, or raw exception messages are returned.
- [ ] Confirm the health route is mounted once and does not conflict with another route.
