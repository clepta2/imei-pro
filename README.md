# imei-pro

API de validação de identificadores de aparelho em Cloudflare Workers.
Valida IMEI por dígitos, Luhn e TAC, EID do eSIM, ICCID do chip e IMEISV,
consulta marca/modelo pela base própria de TAC (277.523 registros, montada
da base pública tac-database, licença MIT) e gera IMEI de teste rotulado.
Não armazena o número consultado.

Base: `https://imei-pro-api.lukbras847.workers.dev`

## Rotas

- `GET /health` — saúde e versão
- `GET /api/validar?imei=` — valida IMEI (também aceita serial)
- `GET /api/imei/{imei}` — validação de IMEI pelo caminho
- `GET /api/imeisv/{imeisv}` — validação de IMEISV
- `GET /api/eid/{eid}` — validação de EID
- `GET /api/iccid/{iccid}` — validação de ICCID
- `GET /api/serial/{serial}` — consulta de número de série
- `GET /api/tac/{tac}` — marca/modelo pelo TAC de 8 dígitos
- `GET /api/gerar` — gera IMEI de teste rotulado (`quantidade`, `tac`)
- `GET /fontes` — fontes da base de TAC e limites
- `GET /openapi.json` — OpenAPI

## Uso

Leitura pública, sem chave. Escrita e exclusão respondem 405.
Limite declarado no OpenAPI: 60 pedidos por minuto por IP; o binding
de rate limit nas settings é de 300/60s.

## Código

`worker.js` é o código vivo do worker `imei-pro-api` (conta lukbras847),
gravado em 2026-12-28 a partir da versão `de738201` (deployment `673518bb`)
publicada na Cloudflare.
