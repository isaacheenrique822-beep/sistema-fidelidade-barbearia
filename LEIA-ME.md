# Fidelidade com gamificação para barbearia

| Tela | Endereço | Para quem |
| --- | --- | --- |
| Demonstração | `/demo` | Comece por aqui: entra em qualquer tela com um toque |
| Cartão do cliente | `/` | Carimbos, desafios, prêmios, agenda e provador |
| Barbeiro | `/barbeiro` | Agenda do dia, leitura do QR e provador de cortes |
| Painel do dono | `/painel` | Números, gamificações, clientes, equipe e ajustes |

## Colocar no ar (GitHub e Vercel)

1. No GitHub, crie um repositório **privado** e envie o conteúdo desta pasta (não a pasta em si).
2. No Vercel, clique em **Add New > Project**, escolha o repositório e clique em **Deploy**. Não mude nada nem preencha variáveis.
3. Abra `https://SEU-PROJETO.vercel.app/demo`.

Assim ele abre como demonstração. Os dados são de mentira e voltam ao começo de tempos em tempos, porque ainda não há banco. Qualquer pessoa com o link entra em todas as telas, inclusive no painel.

## Usar com cliente de verdade

1. No Vercel, abra **Storage**, crie um banco **Turso** e conecte ao projeto.
2. Em **Settings > Environment Variables**, crie `ADMIN_PASSWORD` e `APP_SECRET`.
3. Ligue o WhatsApp oficial da Meta com as variáveis `WA_...` e `MSG_DRIVER=meta`. É por ele que o cliente recebe o código de cadastro.
4. Publique de novo e entre em `/painel` com o usuário `dono`.

Todas as variáveis estão em `.env.example`.

## Rodar no computador

Precisa do Node 20 ou mais novo.

```bash
npm install
```

```bash
npm run demo
```

Abra http://localhost:3420/demo.

## Provador de cortes

A foto é lida e desenhada no próprio celular. Ela não é enviada nem guardada. Na primeira abertura, o celular baixa cerca de 34 MB dos endereços oficiais do Google e do jsDelivr, e depois guarda. Por isso esses arquivos não ficam nesta pasta. A câmera ao vivo só funciona em endereço `https` (o Vercel já é).

Os cinco cortes são cabelo de verdade, recortado de fotos de uso livre (créditos em `public/cortes/CREDITOS.txt`). O app encaixa o recorte na cabeça do cliente e acerta cor, luz e degradê.

Melhor resultado: rosto de frente, luz no rosto, testa e orelhas à mostra. Cabelo comprido precisa estar preso.

## Mudar de ramo

Serviços, gamificações, prêmios, níveis e regras ficam em `src/ramo.js`. Para outro negócio, é esse arquivo que muda. O encaixe dos cortes fica em `public/shared/cortes.js` e os recortes de cabelo em `public/cortes/`.

## Conferir se está tudo certo

```bash
npm test
```

O reconhecimento de rosto e cabelo usa o MediaPipe, do Google, com licença Apache 2.0 (`public/visao/LICENSE`).
