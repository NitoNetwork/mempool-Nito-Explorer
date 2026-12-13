# Nito Network Explorer

Nito Network Explorer is the block explorer and mempool interface for Nito.network. It shows blocks, transactions, transparent address history, fees, and mining statistics.

## Nito Core v4 and Orchard

The explorer is prepared for Nito Core v4. Orchard labels and controls appear
when Core confirms activation for the network and chain tip being viewed.
Transparent inputs and outputs remain visible. For Orchard transactions, the
explorer displays the public net movement into or out of the pool when Core
provides it. Private recipients, individual amounts, and wallet balances stay
private.

See the [V4 integration guide](docs/nito-v4-orchard.md) for display rules and
build instructions, the [validation notes](docs/nito-v4-validation.md) for the
tested baseline, and the [ElectrumX manifest](electrumx-provenance.json) for the
bundled source revision.

## Architecture

```text
Nito Core -- persistent JSON-RPC pool ----> Explorer backend
    |
    +----> Nito ElectrumX -- Electrum ----> Explorer backend
                                             |
                                             v
                                      Explorer frontend
```

Nito Core provides live mempool data and block statistics. The bundled
Nito ElectrumX indexer provides transparent address history. The backend connects
to it through the `ELECTRUM` configuration block.

## Requirements

- Nito Core with RPC enabled and `txindex=1`.
- Docker with Compose and BuildKit for a containerized installation.
- For a manual installation, the Node.js version in [`.nvmrc`](.nvmrc),
  Python 3.12, LevelDB, and MariaDB 10.11 LTS.
- A reverse proxy or TLS endpoint for public deployment.

## Nito Core RPC

Example `nito.conf` values:

```ini
server=1
txindex=1
coinstatsindex=1
rpcbind=127.0.0.1
rpcallowip=127.0.0.1
rpcuser=CHANGE_ME_RPC_USER
rpcpassword=CHANGE_ME_RPC_PASSWORD
rpcport=8825
```

Keep RPC bound to trusted interfaces only.

## Nito ElectrumX

The explorer ships the Nito ElectrumX source in `electrumx/`. For a manual
installation:

```bash
cd electrumx
python3 -m venv venv
. venv/bin/activate
python -m pip install --upgrade pip
python -m pip install .
```

For Orchard indexing, build the shared library using the
[V4 build instructions](docs/nito-v4-orchard.md#qualification-and-provenance)
and set `NITO_ORCHARD_LIBRARY` to the absolute path of the resulting library.

Minimal service environment:

```bash
export COIN=Nito
export NET=mainnet
export DB_DIRECTORY=/var/lib/nito-electrumx
export DB_ENGINE=leveldb
export DAEMON_URL=http://CHANGE_ME_RPC_USER:CHANGE_ME_RPC_PASSWORD@127.0.0.1:8825/
export SERVICES=tcp://127.0.0.1:51001,rpc://127.0.0.1:8000
export REPORT_SERVICES=
export PEER_DISCOVERY=off
export PEER_ANNOUNCE=
export CACHE_MB=512
electrumx_server
```

For a public Electrum service, use the examples in `electrumx/deployment/` and expose only the intended Electrum ports.

## Backend Configuration

Copy the sample configuration and edit credentials:

```bash
cp mempool-config.json.sample mempool-config.json
```

Required Nito settings:

```json
{
  "MEMPOOL": {
    "NETWORK": "mainnet",
    "BACKEND": "electrum"
  },
  "CORE_RPC": {
    "HOST": "127.0.0.1",
    "PORT": 8825,
    "USERNAME": "CHANGE_ME",
    "PASSWORD": "CHANGE_ME"
  },
  "ELECTRUM": {
    "HOST": "127.0.0.1",
    "PORT": 51001,
    "TLS_ENABLED": false
  }
}
```

## Docker Deployment

Docker Compose starts MariaDB, Nito ElectrumX, the explorer backend, and the
frontend. It connects to an existing Nito Core node.

1. Copy `.env.sample` to `.env` and fill in the Core RPC and database settings.
2. Prepare the library on the target Linux architecture using the
   [V4 build instructions](docs/nito-v4-orchard.md#qualification-and-provenance).
   Set `NITO_ORCHARD_BUILD_DIR` to the build output directory. On Windows, run
   the library build in WSL for Linux containers.
3. Run `docker compose up --build` from the repository root.

Compose generates the backend configuration from `.env`. Use matching Core
RPC and explorer network settings, with separate data volumes for each network.
See the [Docker deployment guide](docker/README.md) for more options.

For bridge networking on Linux, bind Core RPC to a trusted host interface
reachable from the containers and allow the Docker subnet. Use the manual
deployment for a Core RPC listener bound to host loopback.

## Manual Backend

```bash
cd backend
npm ci --no-install-links
npm run build
MEMPOOL_CONFIG_FILE=../mempool-config.json npm run start
```

## Manual Frontend

```bash
cd frontend
cp mempool-frontend-config.sample.json mempool-frontend-config.json
npm ci --no-install-links
npm run build:public
```

Serve the generated frontend with nginx or another static web server, and proxy `/api/v1/` and `/api/` to the backend.
Enable [Gzip for the explorer](docs/production-deployment.md#nginx-compression) so first-time visitors download compressed scripts and styles. The Compose template includes this setting.

The public build ships English plus the original 32 community translation choices.
Every exposed locale is built and route-checked, and automated terminology checks
reject translations that map Nito or nitoshi source text back to Bitcoin units.
Strings that the community catalog does not yet translate intentionally fall back
to English; this is not a claim that every translation has received native-speaker review.

## Development Checks

Recommended local checks before pushing explorer changes:

```bash
cd backend
npm run build

cd ../frontend
npm run test:money
npm run test:features
npm run test:locales
npm run test:shared-cache
npm run build:public

cd ../electrumx
python -m pytest tests/lib/test_tx.py
```

## Public Deployment Checklist

- Fill `.env` or `mempool-config.json` from the samples; never commit edited secrets.
- Use a separate ElectrumX data directory when migrating from Electrs.
- Verify `/api/v1/blocks/tip/height`, `/api/v1/fees/recommended`, and a transparent
  transaction page. Verify a private transaction page on a network with Orchard active.
- Keep Nito Core RPC, MariaDB and ElectrumX RPC bound to trusted interfaces.
- Confirm the ElectrumX height matches Nito Core before directing the backend to it.
- During a migration, start Nito ElectrumX on unused local ports, validate it, then restart only the explorer backend. Stop the old Electrs service only after the explorer passes its checks.

The production-oriented systemd examples and the safe Electrs-to-ElectrumX migration sequence are documented in [docs/production-deployment.md](docs/production-deployment.md).
See the [large-address history guide](docs/large-address-history.md) for
preparing and checking the address index.

## Security Notes

- Do not publish RPC credentials, cookies, wallet files, private keys or TLS private keys.
- Keep Nito Core RPC on a trusted interface.
- Treat Bech32x private wallet state as wallet data, not explorer data.
- Do not expose internal ElectrumX RPC unless it is protected.

See [SECURITY.md](SECURITY.md) for vulnerability reporting and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for upstream attribution and
licensing boundaries.
