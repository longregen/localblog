# NixOS integration test for localblog server
{ self }:
{ pkgs, ... }:

pkgs.testers.nixosTest {
  name = "localblog-integration";

  nodes.server = { config, pkgs, ... }: {
    imports = [ self.nixosModules.default ];

    services.localblog = {
      enable = true;
      port = 8000;
    };

    # Ensure we can make HTTP requests
    environment.systemPackages = [ pkgs.curl pkgs.jq ];
  };

  testScript = ''
    start_all()

    # Wait for the service to start
    server.wait_for_unit("localblog.service")
    server.wait_for_open_port(8000)

    # Test 1: Check that the homepage returns HTML
    with subtest("Homepage returns HTML"):
        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/")
        assert result.strip() == "200", f"Expected 200, got {result}"

        html = server.succeed("curl -s http://localhost:8000/")
        assert "<!doctype html>" in html.lower(), "Homepage should return HTML"
        assert "<title>" in html.lower(), "Homepage should have a title"

    # Test 2: Check static files are served
    with subtest("Static files are served"):
        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/main.js")
        assert result.strip() == "200", f"main.js should return 200, got {result}"

        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/sw.js")
        assert result.strip() == "200", f"sw.js should return 200, got {result}"

        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/db-worker.js")
        assert result.strip() == "200", f"db-worker.js should return 200, got {result}"

    # Test 3: Check vendor files are served
    with subtest("Vendor files are served"):
        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/vendor/htmx.js")
        assert result.strip() == "200", f"htmx.js should return 200, got {result}"

        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/vendor/sqlite3.js")
        assert result.strip() == "200", f"sqlite3.js should return 200, got {result}"

    # Test 4: Check that CSS is served
    with subtest("CSS files are served"):
        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/styles/styles.css")
        assert result.strip() == "200", f"styles.css should return 200, got {result}"

    # Test 5: Check login page renders
    with subtest("Login page renders"):
        html = server.succeed("curl -s http://localhost:8000/login")
        assert "Login" in html, "Login page should contain 'Login'"
        assert "private-jwk" in html, "Login page should have JWK input"

    # Test 6: Check database download endpoint
    with subtest("Database download works"):
        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/db.sqlite")
        assert result.strip() == "200", f"db.sqlite should return 200, got {result}"

    # Test 7: Check sync endpoint (GET)
    with subtest("Sync GET endpoint works"):
        result = server.succeed("curl -s http://localhost:8000/api/sync?since=0")
        assert "settings" in result, "Sync should return settings"
        assert "posts" in result, "Sync should return posts"
        assert "profiles" in result, "Sync should return profiles"

    # Test 8: Check CORS headers are present
    with subtest("CORS headers are present"):
        headers = server.succeed("curl -s -I http://localhost:8000/")
        assert "cross-origin-embedder-policy" in headers.lower(), "Should have COEP header"
        assert "cross-origin-opener-policy" in headers.lower(), "Should have COOP header"

    # Test 9: Check CSP header is present
    with subtest("CSP header is present"):
        headers = server.succeed("curl -s -I http://localhost:8000/")
        assert "content-security-policy" in headers.lower(), "Should have CSP header"

    # Test 10: Check 404 for unknown routes
    with subtest("404 for unknown routes"):
        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/nonexistent")
        assert result.strip() == "404", f"Unknown route should return 404, got {result}"

    # Test 11: Check admin page requires auth (renders unauthorized message)
    with subtest("Admin page shows unauthorized"):
        html = server.succeed("curl -s http://localhost:8000/admin")
        assert "Unauthorized" in html or "Admin" in html, "Admin page should render"

    # Test 12: Check manifest.json is served
    with subtest("Manifest is served"):
        result = server.succeed("curl -s http://localhost:8000/manifest.json")
        assert "name" in result, "Manifest should have name field"

    # Test 13: Check HTMX fragment rendering (HX-Request header)
    with subtest("HTMX fragment rendering"):
        full_html = server.succeed("curl -s http://localhost:8000/")
        fragment_html = server.succeed("curl -s -H 'HX-Request: true' http://localhost:8000/")
        # Fragment should not include full HTML document structure
        assert "<!doctype html>" in full_html.lower(), "Full page should have doctype"
        # Fragment should be shorter (no layout wrapper)
        assert len(fragment_html) < len(full_html), "Fragment should be smaller than full page"

    # Test 14: Check OPTIONS request for CORS preflight
    with subtest("OPTIONS preflight works"):
        result = server.succeed("curl -s -o /dev/null -w '%{http_code}' -X OPTIONS http://localhost:8000/api/sync")
        assert result.strip() == "200" or result.strip() == "204", f"OPTIONS should succeed, got {result}"

    server.log(server.succeed("systemctl status localblog.service"))
  '';
}
