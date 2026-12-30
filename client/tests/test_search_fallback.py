from client.src.tools.registry import google_search

res = google_search("noticias recentes brasil")
print("RESULT:", res[:500])
assert "Busca Alternativa DuckDuckGo" in res or len(res) > 50
print("SUCCESS!")
