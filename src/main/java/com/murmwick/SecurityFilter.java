package com.murmwick;

import java.io.IOException;
import java.util.function.Supplier;
import jakarta.servlet.*;
import jakarta.servlet.http.*;

public final class SecurityFilter implements Filter {
    private final Supplier<String> password;
    public SecurityFilter() { this(TesterCredential::password); }
    SecurityFilter(Supplier<String> password) { this.password = password; }

    public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain) throws IOException, ServletException {
        HttpServletRequest req = (HttpServletRequest) request;
        HttpServletResponse res = (HttpServletResponse) response;
        request.setCharacterEncoding("UTF-8");
        res.setCharacterEncoding("UTF-8");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
        res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; media-src 'self' data: https: blob:; connect-src 'self' " + DeploymentConfig.websocketSources() + "; frame-src 'self' https://www.openstreetmap.org; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
        res.setHeader("Cache-Control", "no-store");
        String endpoint=req.getServletPath()+java.util.Objects.toString(req.getPathInfo(),"");
        // Operational endpoints contain no regional/user data. The private recovery
        // endpoint still authenticates its Bearer token in ApiServlet.
        if("GET".equals(req.getMethod())&&java.util.Set.of("/api/health","/api/server","/api/cluster-health","/api/internal/recovery-ready").contains(endpoint)){
            chain.doFilter(request,response);return;
        }
        // Redemption needs a proof from the admitted, signed-in browser session. Native requests have no browser cookie.
        if("POST".equals(req.getMethod())&&(DesktopConnection.PATH.equals(endpoint)||DesktopDiagnosticsServlet.PATH.equals(endpoint))){
            chain.doFilter(request,response);return;
        }
        if ("/access.css".equals(req.getServletPath()) || RegionAccess.allowed(GeoCountry.forRequest(req), req.getSession(false))) {
            boolean sameSitePost="POST".equals(req.getMethod())&&"web".equals(req.getHeader("X-Murmwick-Client"))
                &&DeploymentConfig.allowsOrigin(req.getHeader("Origin"));
            if(("/api/account".equals(endpoint)&&"GET".equals(req.getMethod()))
                    ||(endpoint.startsWith("/api/")&&sameSitePost)
                    ||("/realtime".equals(endpoint)&&DeploymentConfig.allowsOrigin(req.getHeader("Origin")))){
                try{TrustedLogin.resume(req);}
                catch(Exception unavailable){
                    AtomicHttp.failure(res,503,"CLUSTER_UNAVAILABLE","服务器故障，请等待恢复",null);
                    return;
                }
            }
            chain.doFilter(request, response);
            return;
        }
        String configured = password.get();
        if (configured == null || configured.isEmpty()) {
            res.sendError(503, "Tester access is not configured");
            return;
        }
        HttpSession session = req.getSession(true);
        boolean submitted = "/_access".equals(req.getServletPath()) && "POST".equals(req.getMethod()) && req.getContentType() != null
                && req.getContentType().toLowerCase(java.util.Locale.ROOT).startsWith("application/x-www-form-urlencoded")
                && req.getParameter("murmwick_access_token") != null;
        boolean invalid = false;
        if (submitted) {
            if (RegionAccess.matches(req.getParameter("murmwick_access_token"), (String) session.getAttribute(RegionAccess.TOKEN))
                    && RegionAccess.matches(req.getParameter("murmwick_access_password"), configured)) {
                req.changeSessionId();
                session.setAttribute(RegionAccess.VERIFIED, Boolean.TRUE);
                session.removeAttribute(RegionAccess.TOKEN);
                // The target comes only from the current request, not a user-supplied return URL.
                String target = (String) session.getAttribute(RegionAccess.RETURN_TO);
                session.removeAttribute(RegionAccess.RETURN_TO);
                if (target == null || !target.startsWith(req.getContextPath() + "/") || target.startsWith("//") || target.indexOf('\r') >= 0 || target.indexOf('\n') >= 0 || target.indexOf('\\') >= 0 || target.startsWith(req.getContextPath() + "/api/gmail")) target = req.getContextPath() + "/";
                res.setStatus(HttpServletResponse.SC_SEE_OTHER);
                res.setHeader("Location", target);
                return;
            }
            invalid = true;
        }
        if (!submitted && "GET".equals(req.getMethod()) && !"/_access".equals(req.getServletPath())) {
            boolean gmailPath=req.getRequestURI().startsWith(req.getContextPath()+"/api/gmail");
            String target = gmailPath ? req.getContextPath()+"/" : req.getRequestURI();
            String query = gmailPath ? null : req.getQueryString();
            if (query != null && query.indexOf('\r') < 0 && query.indexOf('\n') < 0) target += "?" + query;
            session.setAttribute(RegionAccess.RETURN_TO, target);
        }
        String country = GeoCountry.forRequest(req);
        boolean knownRestricted = country != null && (country.trim().equalsIgnoreCase("CN") || country.trim().equalsIgnoreCase("HK") || country.trim().equalsIgnoreCase("MO"));
        res.setStatus(HttpServletResponse.SC_FORBIDDEN);
        res.setContentType("text/html;charset=UTF-8");
        // Relative stylesheet works for both public root and direct Tomcat context, with proxy path rewriting.
        String depthPath = req.getRequestURI().substring(req.getContextPath().length());
        int slashCount = Math.max(0, depthPath.lastIndexOf('/'));
        StringBuilder cssPath = new StringBuilder();
        for (int i = 0; i < slashCount; i++) if (depthPath.charAt(i) == '/') cssPath.append("../");
        String action = cssPath.toString() + "_access";
        cssPath.append("access.css");
        // A native switch also works before JavaScript or application storage is available.
        boolean chinese = invalid && "zh".equals(req.getParameter("language"));
        String region = knownRestricted
                ? "This service is unavailable to the public in mainland China, Macao and Hong Kong."
                : "We could not verify your region.";
        String regionZh = knownRestricted
                ? "您当前位于中国大陆、澳门或香港地区。本系统不向这些地区的公众开放。"
                : "暂时无法确认您的访问地区。";
        String error = invalid ? """
                <p class="error" role="alert"><span class="en" lang="en">Verification failed. Check your password and try again.</span>
                  <span class="zh" lang="zh-CN">验证失败，请检查密码后重试。</span></p>
                """ : "";
        res.getWriter().write("""
                <!doctype html>
                <html lang="en"><head>
                  <meta charset="utf-8">
                  <meta name="viewport" content="width=device-width,initial-scale=1">
                  <title>Tester verification · Murmwick</title>
                  <link rel="stylesheet" href="%s">
                  <style>
                    #language { position: absolute; width: 1px; min-height: 1px; height: 1px; opacity: 0; }
                    .language { float: right; margin: 0; color: #b7c9ff; cursor: pointer; }
                    #language:focus-visible + label { outline: 2px solid #8fa7ff; outline-offset: 4px; }
                    #language:not(:checked) ~ * .zh, #language:checked ~ * .en { display: none; }
                    h1 { clear: both; }
                  </style>
                </head><body><main class="card">
                  <form method="post" action="%s">
                    <input id="language" name="language" type="checkbox" value="zh"%s>
                    <label class="language" for="language"><span class="en" lang="zh-CN">中文</span><span class="zh" lang="en">English</span></label>
                    <div class="brand">MURMWICK</div>
                    <h1><span class="en" lang="en">Tester verification</span><span class="zh" lang="zh-CN">测试人员验证</span></h1>
                    <p><span class="en" lang="en">%s If you are a tester, enter your password to continue.</span>
                      <span class="zh" lang="zh-CN">%s如您是本系统的测试人员，请输入密码继续。</span></p>
                    <input type="hidden" name="murmwick_access_token" value="%s">
                    <label for="tester-password"><span class="en" lang="en">Tester password</span><span class="zh" lang="zh-CN">测试人员密码</span></label>
                    <input id="tester-password" name="murmwick_access_password" type="password" autocomplete="current-password" required autofocus>
                    %s
                    <button type="submit"><span class="en" lang="en">Verify and continue</span><span class="zh" lang="zh-CN">验证并继续</span></button>
                    <p class="credit"><span class="en" lang="en">IP location data from </span><span class="zh" lang="zh-CN">IP 地理位置数据：</span><a href="https://db-ip.com">DB-IP</a></p>
                  </form>
                </main></body></html>
                """.formatted(RegionAccess.escape(cssPath.toString()), RegionAccess.escape(action), chinese ? " checked" : "",
                              region, regionZh, RegionAccess.escape(RegionAccess.token(session)), error));
    }
}
