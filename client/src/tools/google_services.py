import os
import json
import datetime
from typing import Optional

def _get_google_credentials():
    creds_json = os.environ.get("GOOGLE_CREDENTIALS_JSON")
    if creds_json:
        try:
            return json.loads(creds_json)
        except Exception:
            pass
    
    creds_path = os.environ.get("GOOGLE_CREDENTIALS_PATH", "credentials.json")
    if os.path.exists(creds_path):
        try:
            with open(creds_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return None

def list_calendar_events(calendar_id: str = "primary", max_results: int = 10) -> str:
    """Lista os próximos eventos da agenda do Google Calendar."""
    try:
        from google.oauth2.credentials import Credentials
        from googleapiclient.discovery import build
        
        token_path = os.environ.get("GOOGLE_TOKEN_PATH", "token.json")
        if os.path.exists(token_path):
            creds = Credentials.from_authorized_user_file(token_path)
            service = build('calendar', 'v3', credentials=creds)
            now = datetime.datetime.utcnow().isoformat() + 'Z'
            events_result = service.events().list(
                calendarId=calendar_id, timeMin=now,
                maxResults=max_results, singleEvents=True,
                orderBy='startTime').execute()
            events = events_result.get('items', [])
            if not events:
                return "Nenhum evento futuro encontrado na agenda."
            
            output = []
            for event in events:
                start = event['start'].get('dateTime', event['start'].get('date'))
                event_id = event.get('id', '')
                output.append(f"- [ID: {event_id}] [{start}] {event.get('summary', 'Sem Título')}")
            return "\n".join(output)
    except ImportError:
        pass
    except Exception as e:
        return f"Erro ao acessar Google Calendar API: {e}"

    return "Google Calendar API não configurada com OAuth2 token. Por favor configure GOOGLE_TOKEN_PATH."

def add_calendar_event(summary: str, start_time: str, end_time: Optional[str] = None, description: Optional[str] = None) -> str:
    """Adiciona um evento no Google Calendar (start_time e end_time no formato ISO 8601, ex: 2026-12-28T10:00:00Z)."""
    try:
        from google.oauth2.credentials import Credentials
        from googleapiclient.discovery import build
        
        token_path = os.environ.get("GOOGLE_TOKEN_PATH", "token.json")
        if os.path.exists(token_path):
            creds = Credentials.from_authorized_user_file(token_path)
            service = build('calendar', 'v3', credentials=creds)
            
            if not end_time:
                dt = datetime.datetime.fromisoformat(start_time.replace('Z', '+00:00'))
                dt_end = dt + datetime.timedelta(hours=1)
                end_time = dt_end.isoformat().replace('+00:00', 'Z')

            event = {
                'summary': summary,
                'description': description or '',
                'start': {'dateTime': start_time},
                'end': {'dateTime': end_time},
            }
            
            event_result = service.events().insert(calendarId='primary', body=event).execute()
            return f"Evento criado com sucesso no Google Calendar! ID: {event_result.get('id')} - Link: {event_result.get('htmlLink')}"
    except ImportError:
        pass
    except Exception as e:
        return f"Erro ao adicionar evento no Google Calendar: {e}"

    return "Google Calendar API não configurada."

def update_calendar_event(event_id: str, summary: Optional[str] = None, start_time: Optional[str] = None, end_time: Optional[str] = None, description: Optional[str] = None) -> str:
    """Altera um evento existente no Google Calendar pelo ID do evento."""
    try:
        from google.oauth2.credentials import Credentials
        from googleapiclient.discovery import build
        
        token_path = os.environ.get("GOOGLE_TOKEN_PATH", "token.json")
        if os.path.exists(token_path):
            creds = Credentials.from_authorized_user_file(token_path)
            service = build('calendar', 'v3', credentials=creds)
            
            # Primeiro busca o evento atual
            event = service.events().get(calendarId='primary', eventId=event_id).execute()
            
            if summary:
                event['summary'] = summary
            if description is not None:
                event['description'] = description
            if start_time:
                event['start'] = {'dateTime': start_time}
            if end_time:
                event['end'] = {'dateTime': end_time}
                
            updated_event = service.events().update(calendarId='primary', eventId=event_id, body=event).execute()
            return f"Evento atualizado com sucesso! ID: {updated_event.get('id')} - Título: {updated_event.get('summary')}"
    except ImportError:
        pass
    except Exception as e:
        return f"Erro ao atualizar evento no Google Calendar: {e}"

    return "Google Calendar API não configurada."

def delete_calendar_event(event_id: str) -> str:
    """Remove/deleta um evento do Google Calendar pelo ID do evento."""
    try:
        from google.oauth2.credentials import Credentials
        from googleapiclient.discovery import build
        
        token_path = os.environ.get("GOOGLE_TOKEN_PATH", "token.json")
        if os.path.exists(token_path):
            creds = Credentials.from_authorized_user_file(token_path)
            service = build('calendar', 'v3', credentials=creds)
            
            service.events().delete(calendarId='primary', eventId=event_id).execute()
            return f"Evento ID {event_id} removido com sucesso do Google Calendar."
    except ImportError:
        pass
    except Exception as e:
        return f"Erro ao remover evento no Google Calendar: {e}"

    return "Google Calendar API não configurada."

def authenticate_google_calendar() -> str:
    """Inicia o fluxo OAuth2 para autenticar na API do Google Calendar e salvar o token.json."""
    try:
        from google_auth_oauthlib.flow import InstalledAppFlow
        SCOPES = ['https://www.googleapis.com/auth/calendar']
        
        creds_path = os.environ.get("GOOGLE_CREDENTIALS_PATH", "credentials.json")
        token_path = os.environ.get("GOOGLE_TOKEN_PATH", "token.json")
        
        if not os.path.exists(creds_path):
            return f"Arquivo de credenciais do Google ({creds_path}) não encontrado. Por favor, coloque o arquivo de credenciais OAuth2 do GCP no diretório."
        
        flow = InstalledAppFlow.from_client_secrets_file(creds_path, SCOPES)
        creds = flow.run_local_server(port=0)
        
        with open(token_path, 'w', encoding='utf-8') as token:
            token.write(creds.to_json())
            
        return f"Autenticação do Google Calendar realizada com sucesso! Token salvo em {token_path}."
    except ImportError:
        return "Dependências de OAuth2 do Google não instaladas (google-auth-oauthlib)."
    except Exception as e:
        return f"Erro na autenticação do Google Calendar: {e}"

