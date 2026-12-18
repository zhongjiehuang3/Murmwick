# Tomcat 11 proxy and tester credentials

[English](tomcat-proxy-security.md) · [简体中文](tomcat-proxy-security.zh-CN.md)

This record describes the configuration reviewed on 11 November 2026. At that point, end-to-end access, session and failure checks were still required before enabling production writes.

## Client address

The installed `RemoteIpValve` trusts only the loopback reverse proxy. Nginx must overwrite `X-Forwarded-For` and `X-Real-IP` with the actual client address. Tomcat can rewrite the servlet's remote address, so checking that address alone for loopback would classify public requests as coming from an unknown country.

[`GeoCountry`](../src/main/java/com/murmwick/GeoCountry.java) accepts a valid client IP from a loopback peer. After address rewriting, Tomcat must set the Boolean request attribute `org.apache.tomcat.request.forwarded` to `true` and the rewritten remote address must match the client IP. A header cannot set this attribute. DNS names, address lists, scoped IPv6 addresses, ports and inconsistent sources fail closed. [`RegionAccess`](../src/main/java/com/murmwick/RegionAccess.java) and [`SecurityFilter`](../src/main/java/com/murmwick/SecurityFilter.java) apply the regional and tester rules.

Set `MURMWICK_GEOIP_DB` to the absolute readable path of the DB-IP Country Lite database and preserve attribution. Both isolated hosts received the November 2026 file through the private maintenance channel. Tests covered known addresses in `US`, `CN`, `HK`, `MO` and `GB`, unknown addresses and untrusted peers. HTTP access through Nginx still required separate verification.

## Tester credentials

Set `MURMWICK_TESTER_PASSWORD_FILE` to the absolute path of a regular file owned by `root` or the service user. Use mode `0600` or `0640`. Symbolic links are rejected. Preserve the exact credential bytes without adding a newline. Keep the credential and its digest out of source, documentation, command arguments and logs.

[`TesterCredential`](../src/main/java/com/murmwick/TesterCredential.java) rejects a missing or invalid configured file. The legacy `MURMWICK_TESTER_PASSWORD` variable applies only when no file path is set.

## Isolated host checks

The following paths were prepared on the isolated hosts.

- `/var/lib/codex-validation/app-config/security/tester-password`
- `/var/lib/codex-validation/app-config/security/dbip-country-lite.mmdb`
- `/var/lib/codex-validation/app-config/murmwick-security.json` (paths only)

The security directory used `root:tomcat` and mode `0750`. Both data files used `root:tomcat` and mode `0640`. The existing credential was preserved, with a protected original outside the servers. Check access without printing the credential.

Host-user readability passed. Access from the service namespace, real tester sign-in, session rotation, delivery to the peer and invalidation remained unverified.

## References

- [Tomcat 11.0.27 runtime attributes](https://tomcat.apache.org/tomcat-11.0-doc/config/runtime-attributes.html)
- [RemoteIpValve](https://tomcat.apache.org/tomcat-11.0-doc/api/org/apache/catalina/valves/RemoteIpValve.html)
- [Tomcat 11.0.27 source](https://github.com/apache/tomcat/blob/11.0.27/java/org/apache/catalina/valves/RemoteIpValve.java)
