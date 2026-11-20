# Nexto rate-limit test checklist

- [ ] API still starts and `npm.cmd run build` passes.
- [ ] `npm.cmd run typecheck` passes.
- [ ] A normal API request succeeds.
- [ ] Repeated requests to a sensitive authentication endpoint eventually return HTTP 429.
- [ ] The response body does not expose secrets or stack traces.
- [ ] Legitimate users are not blocked too aggressively during normal use.
- [ ] Production deployment has a correctly configured proxy/trust-proxy setup.
- [ ] If multiple instances are used, replace the in-memory store with a shared store.
