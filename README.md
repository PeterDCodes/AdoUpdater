# AdoUpdater

AdoUpdater gives update clients the latest active version of a project and a temporary, signed Azure DevOps artifact download URL. The Express backend handles Azure requests. The web portal lets administrators manage projects, releases and credentials.

## Repository layout

- [backend/](backend/) contains the Express API, PostgreSQL scripts, Node dependencies, tests and backend Dockerfile.
- [frontend/](frontend/) contains the portal assets, Nginx template and frontend Dockerfile.
- [docker-compose.yaml](docker-compose.yaml) builds each service from its own directory. Keep the shared Compose configuration in the root `.env` outside both build contexts.

## Quickstart

You need Docker Compose and an existing PostgreSQL server with a database for AdoUpdater. Compose starts only the API and portal. From the repository root, run the following on a fresh checkout. Keep your existing `.env` if you already have one.

```sh
cp .env-example .env
openssl rand -hex 32
```

Paste the generated value into `ADMIN_KEY` in `.env`. For live downloads, also set `ADO_PAT` to an Azure DevOps personal access token with access to the build and artifact.

Set these connection variables in the root `.env`. Replace the examples with your PostgreSQL settings.

```dotenv
PGHOST=postgres.example.com
PGPORT=5432
PGDATABASE=ado_updater
PGUSER=ado_updater
PGPASSWORD=replace_me
# PGSSLMODE=verify-full
```

Use a host reachable from the backend container. For PostgreSQL running on the Docker Desktop host, use `host.docker.internal`. Enable `PGSSLMODE=verify-full` for a server using TLS with a trusted certificate.

The backend applies the schema before accepting requests. The database role needs permission to connect, create tables and indexes in the target schema, and read and write the tables and identity sequences. The database itself must already exist.

Start both services together.

```sh
docker compose up -d --build
docker compose ps
```

| Service | Default address | How to use it |
| --- | --- | --- |
| Web portal | [localhost:8080](http://localhost:8080) | Sign in with `ADMIN_KEY`. Sign out or reload to clear the key from memory. |
| Express API | [localhost:3000/release?name=Tier1%20Android%20Tablet](http://localhost:3000/release?name=Tier1%20Android%20Tablet) | Use the unique project name from the portal. A fresh database returns 404 until you add an active release. |

The portal runs on Nginx and forwards `/api/` requests to Express. Only the backend reads the Azure tokens and PostgreSQL database. Both services bind to localhost by default. Add HTTPS and access controls before exposing them to other machines.

Run `docker compose down` to stop both services. The external PostgreSQL server continues running.

## Configure the first download

1. In **Projects**, add a unique project name, Azure DevOps organization and project name.
2. In **Releases**, select the project and enter the version, Azure build ID, artifact name (usually `dist`) and publication time. Check **Active**. The latest active publication time wins, even if it is in the future.
3. In **Credentials**, select the project, enter the variable name `ADO_PAT`, set the token expiry and check **Active**. Keep the token itself in `.env`. “Configured” means the variable has a value. Azure checks the token when a client requests a download.
4. Request the release using your URL-encoded project name.

```sh
curl 'http://localhost:3000/release?name=Tier1%20Android%20Tablet'
```

For separate tokens, use names such as `ADO_PAT_MOBILE`. Suffixes may contain uppercase letters, numbers and underscores. Disable the previous credential before activating another for the same project. After adding or rotating a token in `.env`, run `docker compose up -d --force-recreate ado-updater`.

## PostgreSQL tables

The backend applies the [schema](backend/src/sql/001_schema.sql) at startup. Existing installations automatically rename `projects.name` to `ds_project_name`. Resolve any duplicate names before upgrading or the unique index will fail and the migration will roll back. Run the optional [development seed](backend/src/sql/002_seed.sql) in a PostgreSQL client against a development database after startup. It adds a sample project with release 1.0.2 active and its credential disabled. All three tables use `cd_project` to identify the project.

| Table | Purpose |
| --- | --- |
| `projects` | Maps each local project ID and unique `ds_project_name` to an Azure DevOps organization and project. |
| `ota_release` | Records each version, build ID, artifact name, publication time and active status. |
| `credential` | Stores the token environment variable name in `secret_ref`, its expiry and active status. Each project can have one active credential. |

## Express API

### GET /release?name=Tier1%20Android%20Tablet

Pass the exact, case-sensitive project name in `name`. The response retains the numeric project ID. This route requires no admin key. The backend selects the latest active release and uses an unexpired credential to request a signed URL from Azure. A successful response looks like this.

```json
{
  "cd_project": 1,
  "version": "1.0.2",
  "url": "https://example.org/dist.zip?sig=example"
}
```

| Status | Meaning |
| --- | --- |
| 400 | Missing, blank or repeated name |
| 404 | No active release for the project |
| 502 | Azure artifact URL lookup failed |
| 503 | No usable Azure credential |

Azure API references

- [Build Artifacts – Get (4.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/build/artifacts/get?view=azure-devops-rest-4.1)
- [Pipeline Artifacts – Get (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/pipelines/artifacts/get?view=azure-devops-rest-7.1) describes the `signedContent` option used by this service.

### Management routes

Send `Authorization: Bearer <ADMIN_KEY>` with every management request. An empty `ADMIN_KEY` disables these routes.

| Collection | Generated ID | Editable fields |
| --- | --- | --- |
| `/api/projects` | `cd_project` | `ds_project_name`, `ado_organization`, `ado_project` |
| `/api/releases` | `cd_release` | `cd_project`, `version`, `ado_build_id`, `artifact_name`, `published_at`, `is_active` |
| `/api/credentials` | `cd_credential` | `cd_project`, `secret_ref`, `expires_at`, `is_active` |

Use `GET` to list records and `POST` to create one. Append the record ID for `PUT` or `DELETE`, for example `PUT /api/releases/2`. Send JSON with all editable fields for updates. Use Unix timestamps in seconds and numeric `0` or `1` for `is_active`.

## Backend development

With Node.js 24 or later, run the following from the repository root.

```sh
cd backend
npm ci
npm start
```

The start script loads the root `.env`. For a local Node process, use a PostgreSQL hostname reachable from your shell.

To run the integration test from `backend/`, use `node --env-file=../.env --test` with a development database. The test creates and drops an isolated schema, so the test role needs `CREATE` on the database.
