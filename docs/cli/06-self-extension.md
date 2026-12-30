# Etapa 6: Auto-Extensão e Evolução Contínua do Assistente

O assistente JARVIS possui a capacidade de estender a si mesmo através de function calling e ferramentas de terminal (`write_file`, `run_safe_command`), permitindo criar novos módulos, novas ferramentas ou ajustar seu próprio código dinamicamente quando solicitado ou conforme necessidades de evolução detectadas.

## Diretrizes de Auto-Extensão
1. **Segurança e Validação:** Toda alteração de código ou criação de nova ferramenta deve ser validada executando a suíte de testes (`pytest`).
2. **Registro Automático:** Novas ferramentas devem ser registradas no `registry.py` do cliente e disponibilizadas para o modelo Gemini Live / chat via function declarations.
3. **Persistência:** Modificações de código devem ser gravadas diretamente no repositório local utilizando ferramentas apropriadas (`write_file`, `replace`).
