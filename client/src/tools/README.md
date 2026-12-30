# NEXUS-THROW Client Integration Guide for SKYNET Agent

Este guia instrui o Agente SKYNET sobre como utilizar o módulo `client/src/tools/nexus_client.py` para interagir em tempo real com o hub de transferência **NEXUS-THROW**.

## Como Usar o `NexusClient`

O cliente em Python conecta-se ao Worker Hono hospedado na Cloudflare (`https://skynet-nexus-throw.eneagonlosamigos.workers.dev`) utilizando o token de agente autenticado (`NEXUS_AGENT_TOKEN`) e a sala ativa (`NEXUS_ROOM_ID`).

### 1. Inicialização

```python
from client.src.tools.nexus_client import NexusClient

# Carrega automaticamente das variáveis de ambiente (.env) ou parâmetros explícitos
nexus = NexusClient(
    worker_url="https://skynet-nexus-throw.eneagonlosamigos.workers.dev",
    room_id="SEU_ROOM_ID",
    agent_token="SEU_AGENT_TOKEN"
)
```

### 2. Listar Cards da Sala (`list_room_cards`)
Retorna os últimos cards enviados na sala (incluindo cards de texto, código, links e ações estruturadas).

```python
cards = nexus.list_room_cards(limit=20)
for card in cards:
    print(f"[{card['id']}] De: {card['sender_name']} | Tipo: {card['card_type']} | Status: {card.get('status')}")
    print(f"Conteúdo: {card['content']}")
```

### 3. Arremessar Card ou Action para um Dispositivo (`throw_to_device`)
Envia um card para um dispositivo específico ou faz broadcast (`target=None`).

```python
# Enviando um card do tipo 'action' (com payload JSON estruturado)
import json

action_payload = json.dumps({
    "intent": "open_preview",
    "target": "PC",
    "params": {"file": "index.html"}
})

response = nexus.throw_to_device(
    target=None, # None = Broadcast para todos na sala
    card_type="action",
    title="SKYNET Automation Action",
    content=action_payload
)
print("Card arremessado com sucesso:", response)
```

### 4. Confirmar Processamento (ACK) (`ack_card`)
Marca um card de ação como processado/confirmado (`status = 'acked'`).

```python
card_id = "uuid-do-card-recebido"
response = nexus.ack_card(card_id)
print("Card confirmado:", response)
```
