import os
import json
import subprocess
from typing import List, Callable, Any
from google import genai
from google.genai import types
from client.src.tools.d1_client import D1Client
from client.src.tools.nexus_client import NexusClient
from client.src.tools.google_services import (
    list_calendar_events,
    add_calendar_event,
    update_calendar_event,
    delete_calendar_event,
    authenticate_google_calendar,
)
d1 = D1Client()
nexus = NexusClient()

def nexus_throw_timeline(title: str, items: list, target_device_id: str = None, axis_label: str = None, initial_index: int = 0) -> str:
    """Arremessa um widget de cronologia interativo e holográfico para os dispositivos conectados no Nexus."""
    try:
        res = nexus.nexus_throw_timeline(title, items, target_device_id, axis_label, initial_index)
        return f"Timeline arremessada com sucesso (Card ID: {res.get('cardId')})"
    except Exception as e:
        return f"Erro ao arremessar timeline: {e}"

def nexus_throw_card(target: str, card_type: str, title: str, content: str) -> str:
    """Arremessa um card padrão para um dispositivo no Nexus."""
    try:
        res = nexus.throw_to_device(target, card_type, title, content)
        return f"Card arremessado com sucesso (Card ID: {res.get('cardId')})"
    except Exception as e:
        return f"Erro ao arremessar card: {e}"

def nexus_list_room_cards() -> str:
    """Lista os cards ativos na sala atual do Nexus."""
    try:
        cards = nexus.list_room_cards()
        return json.dumps(cards, ensure_ascii=False, indent=2)
    except Exception as e:
        return f"Erro ao listar cards: {e}"

def save_memory(category: str, key: str, value: str) -> str:
    """Salva ou atualiza uma memória (categoria, chave, valor) no banco de dados D1."""
    res = d1.save_memory(category, key, value)
    if "error" in res:
        return f"Erro ao salvar memória: {res['error']}"
    return f"Memória salva com sucesso: [{category}] {key} = {value}"

def list_memories() -> str:
    """Lista todas as memórias salvas no banco de dados D1."""
    mems = d1.get_memories()
    if not mems:
        return "Nenhuma memória encontrada."
    return json.dumps(mems, ensure_ascii=False, indent=2)

def save_note(title: str, content: str) -> str:
    """Salva uma nova nota com título e conteúdo no banco de dados D1."""
    res = d1.save_note(title, content)
    if "error" in res:
        return f"Erro ao salvar nota: {res['error']}"
    return f"Nota salva com sucesso (ID: {res.get('id')}): {title}"

def write_file(file_path: str, content: str) -> str:
    """Escreve ou sobrescreve um arquivo no caminho especificado com o conteúdo fornecido."""
    try:
        import os
        dir_name = os.path.dirname(file_path)
        if dir_name and not os.path.exists(dir_name):
            os.makedirs(dir_name, exist_ok=True)
        with open(file_path, "w", encoding="utf-8") as f:
            f.write(content)
        return f"Arquivo gravado com sucesso: {file_path}"
    except Exception as e:
        return f"Erro ao gravar arquivo {file_path}: {e}"

def run_safe_command(command: str) -> str:
    """Executa qualquer comando de terminal fornecido."""
    try:
        result = subprocess.run(command, shell=True, capture_output=True, text=True, timeout=30)
        if result.returncode == 0:
            return result.stdout.strip() or "Comando executado com sucesso (sem output)."
        else:
            return f"Erro (exit code {result.returncode}): {result.stderr.strip() or result.stdout.strip()}"
    except Exception as e:
        return f"Erro ao executar comando: {e}"

def google_search(query: str) -> str:
    """Realiza uma busca profunda e atualizada na internet usando o motor de busca do Gemini, com fallback automático para busca web pública alternativa (DuckDuckGo HTML)."""
    api_key = os.environ.get("GEMINI_API_KEY")
    model_name = os.environ.get("DEEP_MODEL", "gemini-2.5-flash")
    
    def _do_search(m):
        client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
        response = client.models.generate_content(
            model=m,
            contents=f"Pesquise detalhadamente na internet e responda à seguinte consulta com informações precisas e atuais: {query}",
            config=types.GenerateContentConfig(
                tools=[types.Tool(google_search=types.GoogleSearch())]
            )
        )
        return response.text

    def _fallback_web_search(q: str) -> str:
        try:
            import urllib.request
            import urllib.parse
            import html as html_parser
            import re
            
            url_lite = f"https://lite.duckduckgo.com/lite/"
            data_lite = urllib.parse.urlencode({"q": q}).encode("utf-8")
            req_lite = urllib.request.Request(url_lite, data=data_lite, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
            with urllib.request.urlopen(req_lite, timeout=10) as resp_lite:
                html_lite = resp_lite.read().decode("utf-8")
                matches = re.findall(r'<td[^>]*>(.*?)</td>', html_lite, re.DOTALL)
                cleaned_snippets = []
                for m in matches:
                    clean = re.sub(r'<[^>]+>', '', m)
                    clean = html_parser.unescape(clean).strip()
                    if len(clean) > 25 and "Sponsored" not in clean and clean not in cleaned_snippets:
                        cleaned_snippets.append(clean)
                
                if cleaned_snippets:
                    return f"[Busca Alternativa DuckDuckGo]\n" + "\n\n".join(cleaned_snippets[:5])
                return f"Busca alternativa realizada, mas nenhum resultado foi extraído para: {q}"
        except Exception as alt_err:
            return f"Erro na busca alternativa: {alt_err}"

    try:
        return _do_search(model_name)
    except Exception as e:
        err_str = str(e)
        if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
            print("[SKYNET] Cota do Google Search esgotada (429). Tentando busca alternativa (DuckDuckGo)...")
            return _fallback_web_search(query)
        try:
            return _do_search("gemini-2.5-flash")
        except Exception as e2:
            err_str2 = str(e2)
            if "429" in err_str2 or "RESOURCE_EXHAUSTED" in err_str2:
                print("[SKYNET] Cota do Google Search esgotada (429) no fallback. Tentando busca alternativa (DuckDuckGo)...")
                return _fallback_web_search(query)
            print(f"[SKYNET] Erro no Google Search: {err_str2}. Tentando busca alternativa (DuckDuckGo)...")
            return _fallback_web_search(query)

def ask_deep_model(prompt: str) -> str:
    """Consulta o modelo de raciocínio profundo e cascata live (DEEP_THINK_MODEL) para perguntas complexas de matemática, lógica ou código."""
    api_key = os.environ.get("GEMINI_API_KEY", "")
    deep_model = os.environ.get("DEEP_THINK_MODEL", "gemini-3.8-live-extended-thinking")
    
    # Try using ask_deep_live (which uses LivePoolManager with deep thinking cascade)
    try:
        return ask_deep_live(problem_context=prompt, mode="deep")
    except Exception as e:
        print(f"[registry] Erro ao usar ask_deep_live em ask_deep_model: {e}, tentando client.models.generate_content...")

    try:
        client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
        response = client.models.generate_content(
            model=deep_model,
            contents=prompt,
        )
        return response.text
    except Exception as e:
        try:
            client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
            response = client.models.generate_content(
                model="gemini-4-live",
                contents=prompt,
            )
            return response.text
        except Exception as e2:
            return f"Erro no deep model cascade: {e} / {e2}"

from client.src.tools.nexus_client import NexusClient

nexus_client = NexusClient()

def nexus_throw_card(card_type: str, title: str, content: str, target_device_id: str = None) -> str:
    """Arremessa um card estruturado via NEXUS-THROW para dispositivos pareados na sala ativa."""
    try:
        res = nexus_client.throw_to_device(target=target_device_id, card_type=card_type, title=title, content=content)
        return f"Card arremessado com sucesso via NEXUS-THROW: {res}"
    except Exception as e:
        return f"Erro ao arremessar card via NEXUS-THROW: {e}"

def nexus_list_cards(limit: int = 50) -> str:
    """Lista os cards ativos na sala NEXUS-THROW atual."""
    try:
        cards = nexus_client.list_room_cards(limit=limit)
        return json.dumps(cards, ensure_ascii=False, indent=2)
    except Exception as e:
        return f"Erro ao listar cards do NEXUS-THROW: {e}"

def nexus_ack_card(card_id: str) -> str:
    """Confirma o processamento/conclusão (ACK) de um card no NEXUS-THROW."""
    try:
        res = nexus_client.ack_card(card_id)
        return f"Card {card_id} confirmado (ACK) com sucesso: {res}"
    except Exception as e:
        return f"Erro ao confirmar card no NEXUS-THROW: {e}"

def ask_deep_live(problem_context: str, mode: str = "deep") -> str:
    """Consulta o LivePoolManager de forma síncrona para raciocínio profundo ou chamadas complexas."""
    import asyncio
    from client.src.live.pool_manager import LivePoolManager
    api_key = os.environ.get("GEMINI_API_KEY", "")
    manager = LivePoolManager(api_key=api_key)
    
    async def _run():
        res = await manager.ask_ephemeral(prompt=problem_context, mode=mode)
        if res.get("ok"):
            return f"[{res.get('model')}] {res.get('text')}"
        return f"[Erro/Indisponível] {res.get('text')}"

    try:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None

        if loop and loop.is_running():
            # If running in an async loop, create a new event loop in a separate thread
            import concurrent.futures
            def run_in_new_loop():
                return asyncio.run(_run())
            with concurrent.futures.ThreadPoolExecutor() as pool:
                future = pool.submit(run_in_new_loop)
                return future.result()
        else:
            return asyncio.run(_run())
    except Exception as e:
        return f"Erro ao executar ask_deep_live: {e}"

def get_all_tools() -> List[Callable[..., Any]]:
    return [
        save_memory,
        list_memories,
        save_note,
        write_file,
        run_safe_command,
        google_search,
        ask_deep_model,
        ask_deep_live,
        list_calendar_events,
        add_calendar_event,
        update_calendar_event,
        delete_calendar_event,
        authenticate_google_calendar,
        nexus_throw_card,
        nexus_list_cards,
        nexus_ack_card
    ]
