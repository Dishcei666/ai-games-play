"""Offline Chromium smoke for the actual release package; no server or mocks."""
import hashlib
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "test-results" / "go-material-offline-dist-20261111.json"
SCREENSHOT = ROOT / "test-results" / "go-material-offline-dist-20261111.png"
LOCK = json.loads((ROOT / "docs" / "go-material-candidate-lock-20261111.json").read_text(encoding="utf-8"))
MATERIAL = json.loads((ROOT / "games" / "go" / "benchmarks" / "material-v1.json").read_text(encoding="utf-8"))["cases"]
for filename, expected in LOCK["sources"].items():
    actual = hashlib.sha256((ROOT / "dist" / "games" / "go" / filename).read_bytes()).hexdigest()
    assert actual == expected, f"Stale or unlocked release source: {filename}"

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    context = browser.new_context(viewport={"width": 1440, "height": 960}, offline=True)
    page = context.new_page()
    errors = []
    external = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: external.append(request.url) if request.url.startswith(("http://", "https://")) else None)
    page.goto((ROOT / "dist" / "index.html").as_uri(), wait_until="networkidle")
    assert page.locator('.catalog-games a.game-card[href="games/go/index.html"]').count() == 1
    page.locator('.catalog-games a.game-card[href="games/go/index.html"]').click()
    page.wait_for_load_state("networkidle")
    page.locator("#boardSizeSelect").select_option("9")
    page.locator("#confirmNewGameBtn").click()
    page.locator("#board button[data-index='20']").click()
    page.wait_for_function("document.querySelector('#moveCount').textContent === '2'", timeout=12000)
    assert page.locator("#board .stone.black").count() == 1
    assert page.locator("#board .stone.white").count() == 1
    saved = page.evaluate("JSON.parse(localStorage.getItem('ai-collection.go.game.v1'))")
    game = json.loads(saved["game"]) if isinstance(saved["game"], str) else saved["game"]
    assert [entry["type"] for entry in game["history"]] == ["play", "play"]
    default = page.evaluate("""async () => {
      const controller = new AbortController();
      const pending = GoAI.chooseMove(GoEngine.createGame(9), {difficulty: 'hard', signal: controller.signal});
      controller.abort();
      let cancelled = false;
      try { await pending; } catch (error) { cancelled = error.name === 'AbortError'; }
      const result = await GoAI.chooseMove(GoEngine.createGame(9), {difficulty: 'hard', budgetMs: 0});
      return {cancelled, strategy: result.stats.strategy, ladderMaxPlies: result.stats.ladderMaxPlies, tacticalExtension: result.stats.tacticalExtension, proofRollout: result.stats.proofRollout, shortForcing: result.stats.shortForcing, materialPriority: result.stats.materialPriority};
    }""")
    assert default == {"cancelled": True, "strategy": "proof-guided-stable-v6", "ladderMaxPlies": 0, "tacticalExtension": 1, "proofRollout": False, "shortForcing": False, "materialPriority": False}
    material = page.evaluate("""async (cases) => {
      const output = [];
      for (const item of cases) {
        const game = GoEngine.createPosition(item.initial), before = GoEngine.serialize(game);
        const result = await GoAI.chooseMove(game, {difficulty: 'hard', budgetMs: 10000, ladderMaxPlies: 9, materialPriority: true});
        output.push({id: item.id, move: result.move, expected: item.expected, strategy: result.stats.strategy, materialPriority: result.stats.materialPriority, priorityReason: result.stats.priorityPolicy?.reason || null, selectedProofPlies: result.stats.localProofs.filter(p => p.verified && p.move === result.move).map(p => p.maxPlies), unchanged: GoEngine.serialize(game) === before});
      }
      return output;
    }""", [{"id": case["id"], "initial": case["initial"], "expected": case["preferredMoves"][0]} for case in MATERIAL])
    for entry in material:
        assert entry["move"] == entry["expected"], entry
        assert entry["strategy"] == "material-priority-experiment-v1" and entry["materialPriority"] is True and entry["unchanged"], entry
        if entry["id"].endswith("-vs-2"):
            assert 9 in entry["selectedProofPlies"], entry
    page.locator("#side-white").click()
    page.locator("#confirmNewGameBtn").click()
    page.wait_for_function("document.querySelector('#board .stone.black') !== null", timeout=12000)
    assert page.locator("#moveCount").inner_text() == "1"
    assert page.locator("#board .stone.white").count() == 0
    assert page.evaluate("navigator.onLine") is False
    assert errors == []
    assert external == []
    page.screenshot(path=str(SCREENSHOT), full_page=True)
    report = {
        "protocol": "file",
        "source": "dist/index.html",
        "network": "offline",
        "blackAndWhiteReplies": True,
        "swappedSideReply": True,
        "lockedSources": True,
        "default": default,
        "material": material,
        "scriptErrors": errors,
        "externalRequests": external,
        "screenshot": str(SCREENSHOT.relative_to(ROOT)),
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))
    context.close()
    browser.close()
