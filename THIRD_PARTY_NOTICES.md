# Third-party notices

TaskFlow AI is built on open-source software. This file lists the third-party components it uses and their licenses. Each component stays under its own license; the TaskFlow AI license (see `LICENSE`) does not change those terms.

The package does not include these components' code. Docker, npm, pip and Gradle download them when you build or install TaskFlow AI. The lists below were taken from the lock files for version 1.0.0. Updating dependencies can change them.

## Data

- **Public Jira Dataset.** Montgomery, Lüders & Maalej, "An Alternative Issue Tracking Dataset of Public Jira Repositories", MSR 2022. Dataset licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Used only to validate the delay-risk pipeline (`tools/validation/`). No data from it is included in the product.

## Container images (pulled when you start the stack)

| Image | Used for | License |
|---|---|---|
| `postgres:16-alpine` | Database | PostgreSQL License |
| `valkey/valkey:8.1-alpine` | Queues and rate limits (Redis-compatible) | BSD-3-Clause |
| `caddy:2.10.2-alpine` (optional `proxy` profile) | HTTPS reverse proxy | Apache-2.0 |
| `axllent/mailpit:v1.34.0` (optional `dev-mail` profile, development only) | Test mail inbox | MIT |
| `node:22-alpine` | Backend and web runtime | MIT (Node.js); Alpine packages under their own licenses |
| `python:3.11-slim` | ML service runtime | PSF-2.0 (Python); Debian packages under their own licenses |

## Fonts

- **Geist and Geist Mono** (web app, loaded through `next/font`), SIL Open Font License 1.1.

## Backend (Node.js, production dependencies)

Notes:
- `elkjs` (EPL-2.0) and `@visx/*` come with the Prisma CLI's Studio tool. They are used unmodified.
- `postgres` and `robust-predicates` are released under the Unlicense (public domain).

| Package | Version | License |
|---|---|---|
| @electric-sql/pglite | 0.4.3 | Apache-2.0 |
| @electric-sql/pglite-socket | 0.1.3 | Apache-2.0 |
| @electric-sql/pglite-tools | 0.3.3 | Apache-2.0 |
| @ioredis/commands | 2.0.0 | MIT |
| @nestjs/axios | 12.0.1 | MIT |
| @nestjs/bull-shared | 12.0.0 | MIT |
| @nestjs/bullmq | 12.0.0 | MIT |
| @nestjs/common | 11.2.3 | MIT |
| @nestjs/config | 12.0.1 | MIT |
| @nestjs/core | 11.2.3 | MIT |
| @nestjs/event-emitter | 12.0.1 | MIT |
| @nestjs/jwt | 12.0.2 | MIT |
| @nestjs/passport | 12.0.0 | MIT |
| @nestjs/platform-express | 11.2.10 | MIT |
| @prisma/adapter-pg | 7.10.0 | Apache-2.0 |
| @prisma/client | 7.10.0 | Apache-2.0 |
| @prisma/client-runtime-utils | 7.10.0 | Apache-2.0 |
| @prisma/config | 7.10.1 | Apache-2.0 |
| @prisma/debug | 7.10.0 | Apache-2.0 |
| @prisma/debug | 7.2.0 | Apache-2.0 |
| @prisma/debug | 7.10.1 | Apache-2.0 |
| @prisma/dev | 0.24.17 | ISC |
| @prisma/driver-adapter-utils | 7.10.0 | Apache-2.0 |
| @prisma/engines | 7.10.1 | Apache-2.0 |
| @prisma/engines-version | 8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8 | Apache-2.0 |
| @prisma/fetch-engine | 7.10.1 | Apache-2.0 |
| @prisma/get-platform | 7.2.0 | Apache-2.0 |
| @prisma/get-platform | 7.10.1 | Apache-2.0 |
| @prisma/query-plan-executor | 7.2.0 | Apache-2.0 |
| @prisma/streams-local | 0.1.11 | Apache-2.0 |
| @prisma/studio-core | 0.33.0 | Apache-2.0 |
| @radix-ui/primitive | 1.1.3 | MIT |
| @radix-ui/react-compose-refs | 1.1.2 | MIT |
| @radix-ui/react-primitive | 2.1.3 | MIT |
| @radix-ui/react-slot | 1.2.3 | MIT |
| @radix-ui/react-toggle | 1.1.10 | MIT |
| @radix-ui/react-use-controllable-state | 1.2.2 | MIT |
| @radix-ui/react-use-effect-event | 0.0.2 | MIT |
| @radix-ui/react-use-layout-effect | 1.1.1 | MIT |
| @standard-schema/spec | 1.1.0 | MIT |
| @types/d3-array | 3.0.3 | MIT |
| @types/d3-color | 3.1.0 | MIT |
| @types/d3-delaunay | 6.0.1 | MIT |
| @types/d3-format | 3.0.1 | MIT |
| @types/d3-geo | 3.1.0 | MIT |
| @types/d3-interpolate | 3.0.1 | MIT |
| @types/d3-path | 3.1.1 | MIT |
| @types/d3-scale | 4.0.2 | MIT |
| @types/d3-shape | 3.1.7 | MIT |
| @types/d3-time | 3.0.0 | MIT |
| @types/d3-time-format | 2.1.0 | MIT |
| @types/geojson | 7946.0.16 | MIT |
| @types/jsonwebtoken | 9.0.10 | MIT |
| @types/lodash | 4.17.25 | MIT |
| @types/ms | 2.1.0 | MIT |
| @types/node | 24.13.3 | MIT |
| @types/pg | 8.23.1 | MIT |
| @types/react | 19.2.18 | MIT |
| @types/validator | 13.15.10 | MIT |
| @visx/curve | 4.0.1-alpha.0 | MIT |
| @visx/event | 4.0.1-alpha.0 | MIT |
| @visx/grid | 4.0.1-alpha.0 | MIT |
| @visx/group | 4.0.1-alpha.0 | MIT |
| @visx/point | 4.0.1-alpha.0 | MIT |
| @visx/responsive | 4.0.1-alpha.0 | MIT |
| @visx/scale | 4.0.1-alpha.0 | MIT |
| @visx/shape | 4.0.1-alpha.0 | MIT |
| @visx/vendor | 4.0.0-alpha.0 | MIT AND ISC |
| accepts | 2.0.0 | MIT |
| ajv | 8.20.0 | MIT |
| append-field | 1.0.0 | MIT |
| aws-ssl-profiles | 1.1.2 | MIT |
| axios | 1.20.0 | MIT |
| bcrypt | 6.0.0 | MIT |
| better-result | 2.10.0 | MIT |
| body-parser | 2.4.0 | MIT |
| buffer-equal-constant-time | 1.0.1 | BSD-3-Clause |
| bullmq | 6.3.8 | MIT |
| busboy | 1.6.0 | MIT |
| bytes | 3.1.2 | MIT |
| c12 | 3.3.4 | MIT |
| chokidar | 5.0.0 | MIT |
| class-transformer | 0.5.1 | MIT |
| class-validator | 0.15.1 | MIT |
| classnames | 2.5.1 | MIT |
| cluster-key-slot | 1.1.1 | Apache-2.0 |
| confbox | 0.2.4 | MIT |
| confbox | 0.3.2 | MIT |
| content-disposition | 1.1.0 | MIT |
| content-type | 2.1.0 | MIT |
| content-type | 1.0.5 | MIT |
| cookie | 0.7.2 | MIT |
| cookie-parser | 1.4.7 | MIT |
| cookie-signature | 1.2.2 | MIT |
| cookie-signature | 1.0.6 | MIT |
| cors | 2.8.6 | MIT |
| cross-spawn | 7.0.6 | MIT |
| d3-array | 3.2.1 | ISC |
| d3-array | 3.2.4 | ISC |
| d3-color | 3.1.0 | ISC |
| d3-delaunay | 6.0.2 | ISC |
| d3-format | 3.1.0 | ISC |
| d3-geo | 3.1.0 | ISC |
| d3-interpolate | 3.0.1 | ISC |
| d3-path | 3.1.0 | ISC |
| d3-scale | 4.0.2 | ISC |
| d3-shape | 3.2.0 | ISC |
| d3-time | 3.1.0 | ISC |
| d3-time-format | 4.1.0 | ISC |
| debug | 4.4.3 | MIT |
| deepmerge-ts | 8.0.2 | BSD-3-Clause |
| defu | 6.1.7 | MIT |
| delaunator | 5.1.0 | ISC |
| denque | 2.1.0 | Apache-2.0 |
| depd | 2.0.0 | MIT |
| destr | 2.0.5 | MIT |
| dotenv | 17.4.2 | BSD-2-Clause |
| dotenv | 18.0.3 | BSD-2-Clause |
| dotenv-expand | 13.0.0 | BSD-2-Clause |
| ecdsa-sig-formatter | 1.0.11 | Apache-2.0 |
| effect | 3.22.2 | MIT |
| elkjs | 0.11.1 | EPL-2.0 |
| empathic | 2.0.0 | MIT |
| encodeurl | 2.0.0 | MIT |
| env-paths | 3.0.0 | MIT |
| es-toolkit | 1.52.0 | MIT |
| escape-html | 1.0.3 | MIT |
| etag | 1.8.1 | MIT |
| eventemitter2 | 6.4.9 | MIT |
| express | 5.2.1 | MIT |
| exsolve | 1.2.0 | MIT |
| fast-check | 3.23.2 | MIT |
| fast-decode-uri-component | 1.0.1 | MIT |
| fast-deep-equal | 3.1.3 | MIT |
| fast-querystring | 1.1.2 | MIT |
| fast-uri | 3.1.9 | BSD-3-Clause |
| finalhandler | 2.1.1 | MIT |
| find-my-way | 9.7.0 | MIT |
| foreground-child | 3.3.1 | ISC |
| forwarded | 0.2.0 | MIT |
| fresh | 2.0.0 | MIT |
| generate-function | 2.3.1 | MIT |
| get-port-please | 3.2.0 | MIT |
| giget | 3.3.1 | MIT |
| grammex | 3.1.13 | MIT |
| graphmatch | 1.1.1 | MIT |
| helmet | 8.3.0 | MIT |
| http-errors | 2.0.1 | MIT |
| iconv-lite | 0.7.3 | MIT |
| internmap | 2.0.3 | ISC |
| ioredis | 6.0.0 | MIT |
| ipaddr.js | 1.9.1 | MIT |
| is-promise | 4.0.0 | MIT |
| is-property | 1.0.2 | MIT |
| isexe | 2.0.0 | ISC |
| jiti | 2.7.0 | MIT |
| json-schema-traverse | 1.0.0 | MIT |
| jsonwebtoken | 9.0.3 | MIT |
| jwa | 2.0.1 | MIT |
| jws | 4.0.1 | MIT |
| libphonenumber-js | 1.13.13 | MIT |
| lodash | 4.18.1 | MIT |
| lodash.includes | 4.3.0 | MIT |
| lodash.isboolean | 3.0.3 | MIT |
| lodash.isinteger | 4.0.4 | MIT |
| lodash.isnumber | 3.0.3 | MIT |
| lodash.isplainobject | 4.0.6 | MIT |
| lodash.isstring | 4.0.1 | MIT |
| lodash.once | 4.1.1 | MIT |
| long | 5.3.2 | Apache-2.0 |
| lru.min | 1.1.5 | MIT |
| media-typer | 0.3.0 | MIT |
| merge-descriptors | 2.0.0 | MIT |
| mime-db | 1.52.0 | MIT |
| mime-types | 3.0.2 | MIT |
| mime-types | 2.1.35 | MIT |
| ms | 2.1.3 | MIT |
| multer | 2.5.0 | MIT |
| mysql2 | 3.24.4 | MIT |
| named-placeholders | 1.1.6 | MIT |
| negotiator | 1.1.0 | MIT |
| node-addon-api | 8.9.2 | MIT |
| node-gyp-build | 4.8.4 | MIT |
| nodemailer | 10.6.0 | MIT-0 |
| object-assign | 4.1.1 | MIT |
| ohash | 2.0.12 | MIT |
| on-finished | 2.4.1 | MIT |
| once | 1.4.0 | ISC |
| parseurl | 1.3.3 | MIT |
| passport | 0.7.0 | MIT |
| passport-jwt | 4.0.1 | MIT |
| passport-strategy | 1.0.0 | MIT |
| path-key | 3.1.1 | MIT |
| path-to-regexp | 8.4.2 | MIT |
| pathe | 2.0.3 | MIT |
| perfect-debounce | 2.1.0 | MIT |
| pg | 8.23.0 | MIT |
| pg-protocol | 1.16.0 | MIT |
| pg-types | 2.2.0 | MIT |
| pkg-types | 2.4.0 | MIT |
| postgres | 3.4.7 | Unlicense |
| postgres-array | 3.0.4 | MIT |
| prisma | 7.10.1 | Apache-2.0 |
| proper-lockfile | 4.1.2 | MIT |
| proxy-addr | 2.0.8 | MIT |
| pure-rand | 6.1.0 | MIT |
| qs | 6.17.1 | BSD-3-Clause |
| range-parser | 1.3.0 | MIT |
| raw-body | 3.0.2 | MIT |
| rc9 | 3.1.0 | MIT |
| react | 19.2.8 | MIT |
| react-dom | 19.2.8 | MIT |
| readdirp | 5.1.1 | MIT |
| redis-errors | 1.2.0 | MIT |
| reflect-metadata | 0.2.2 | Apache-2.0 |
| remeda | 2.33.4 | MIT |
| require-from-string | 2.0.2 | MIT |
| ret | 0.5.0 | MIT |
| robust-predicates | 3.0.3 | Unlicense |
| router | 2.2.0 | MIT |
| rxjs | 7.8.2 | Apache-2.0 |
| safe-buffer | 5.2.1 | MIT |
| safe-regex2 | 5.1.1 | MIT |
| safer-buffer | 2.1.2 | MIT |
| semver | 7.8.5 | ISC |
| send | 1.2.1 | MIT |
| serve-static | 2.2.1 | MIT |
| shebang-command | 2.0.0 | MIT |
| shebang-regex | 3.0.0 | MIT |
| signal-exit | 4.1.0 | ISC |
| sql-escaper | 1.7.0 | MIT |
| standard-as-callback | 2.1.0 | MIT |
| statuses | 2.0.2 | MIT |
| std-env | 3.10.0 | MIT |
| streamsearch | 1.1.0 | MIT |
| tslib | 2.8.1 | 0BSD |
| type-is | 2.1.0 | MIT |
| type-is | 1.6.18 | MIT |
| typescript | 5.9.3 | Apache-2.0 |
| undici-types | 7.18.2 | MIT |
| unpipe | 1.0.0 | MIT |
| valibot | 1.4.2 | MIT |
| validator | 13.15.35 | MIT |
| vary | 1.1.2 | MIT |
| which | 2.0.2 | ISC |
| wrappy | 1.0.2 | ISC |
| zeptomatch | 2.1.0 | MIT |

## Web app (Next.js, production dependencies)

Notes:
- `@img/sharp-*` (LGPL-3.0-or-later for the bundled libvips binary) is an optional Next.js image-processing dependency that npm installs for your platform. It is used unmodified and loaded as a separate library.
- `caniuse-lite` data is licensed under CC BY 4.0.

| Package | Version | License |
|---|---|---|
| @emnapi/runtime | 1.11.3 | MIT |
| @img/colour | 1.1.0 | MIT |
| @img/sharp-darwin-arm64 | 0.35.5 | Apache-2.0 |
| @img/sharp-libvips-darwin-arm64 | 1.3.4 | LGPL-3.0-or-later |
| @img/sharp-wasm32 | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later AND MIT |
| @next/env | 16.4.6 | MIT |
| @next/swc-darwin-arm64 | 16.4.6 | MIT |
| @swc/helpers | 0.5.23 | Apache-2.0 |
| @types/react | 19.3.0 | MIT |
| agent-base | 6.0.2 | MIT |
| asynckit | 0.4.0 | MIT |
| axios | 1.20.0 | MIT |
| baseline-browser-mapping | 2.11.26 | Apache-2.0 |
| call-bind-apply-helpers | 1.0.2 | MIT |
| caniuse-lite | 1.0.30001812 | CC-BY-4.0 |
| client-only | 0.0.1 | MIT |
| combined-stream | 1.0.8 | MIT |
| csstype | 3.2.3 | MIT |
| debug | 4.4.3 | MIT |
| delayed-stream | 1.0.0 | MIT |
| detect-libc | 2.1.2 | Apache-2.0 |
| dunder-proto | 1.0.1 | MIT |
| es-define-property | 1.0.1 | MIT |
| es-errors | 1.3.0 | MIT |
| es-object-atoms | 1.1.2 | MIT |
| es-set-tostringtag | 2.1.0 | MIT |
| follow-redirects | 1.16.3 | MIT |
| form-data | 4.0.6 | MIT |
| function-bind | 1.1.2 | MIT |
| get-intrinsic | 1.3.0 | MIT |
| get-proto | 1.0.1 | MIT |
| gopd | 1.2.0 | MIT |
| has-symbols | 1.1.0 | MIT |
| has-tostringtag | 1.0.2 | MIT |
| hasown | 2.0.4 | MIT |
| https-proxy-agent | 5.0.1 | MIT |
| lucide-react | 1.48.0 | ISC |
| math-intrinsics | 1.1.0 | MIT |
| mime-db | 1.52.0 | MIT |
| mime-types | 2.1.35 | MIT |
| nanoid | 3.3.19 | MIT |
| next | 16.4.6 | MIT |
| picocolors | 1.1.1 | ISC |
| postcss | 8.5.23 | MIT |
| proxy-from-env | 2.1.0 | MIT |
| react | 19.2.8 | MIT |
| react-dom | 19.2.8 | MIT |
| semver | 7.8.6 | ISC |
| sharp | 0.35.5 | Apache-2.0 |
| source-map-js | 1.2.2 | BSD-3-Clause |
| styled-jsx | 5.1.6 | MIT |
| tslib | 2.8.1 | 0BSD |
| zustand | 5.0.15 | MIT |

## ML service (Python)

| Package | Version | License |
|---|---|---|
| annotated-doc | 0.0.7 | MIT |
| annotated-types | 0.8.0 | MIT |
| anyio | 4.16.0 | MIT |
| certifi | 2026.11.20 | MPL-2.0 |
| click | 8.5.1 | BSD-3-Clause |
| fastapi | 0.163.1 | MIT |
| h11 | 0.16.0 | MIT |
| httpcore | 1.0.9 | BSD-3-Clause |
| httpx | 0.28.1 | BSD-3-Clause |
| idna | 3.20 | BSD-3-Clause |
| joblib | 1.4.0 | BSD-3-Clause |
| numpy | 1.26.4 | BSD-3-Clause |
| opentelemetry-api | 1.45.2 | Apache-2.0 |
| pydantic | 2.14.3 | MIT |
| pydantic_core | 2.50.4 | MIT |
| scikit-learn | 1.5.0 | BSD-3-Clause |
| scipy | 1.17.1 | BSD-3-Clause |
| starlette | 1.3.1 | BSD-3-Clause |
| threadpoolctl | 3.8.0 | BSD-3-Clause |
| typing-inspection | 0.4.5 | MIT |
| typing_extensions | 4.16.0 | PSF-2.0 |
| uvicorn | 0.29.0 | BSD-3-Clause |

## Android app

The libraries below are bundled into the APK. All of them are licensed under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

| Group | Libraries |
|---|---|
| `androidx.activity` | activity, activity-compose, activity-ktx |
| `androidx.annotation` | annotation, annotation-experimental, annotation-jvm |
| `androidx.arch.core` | core-common, core-runtime |
| `androidx.autofill` | autofill |
| `androidx.collection` | collection, collection-jvm, collection-ktx |
| `androidx.compose.animation` | animation, animation-android, animation-core, animation-core-android |
| `androidx.compose.foundation` | foundation, foundation-android, foundation-layout, foundation-layout-android |
| `androidx.compose.material3` | material3, material3-android |
| `androidx.compose.material` | material-icons-core, material-icons-core-android, material-ripple, material-ripple-android |
| `androidx.compose.runtime` | runtime, runtime-android, runtime-annotation, runtime-annotation-android, runtime-retain, runtime-retain-android, runtime-saveable, runtime-saveable-android |
| `androidx.compose.ui` | ui, ui-android, ui-geometry, ui-geometry-android, ui-graphics, ui-graphics-android, ui-text, ui-text-android, ui-tooling-preview, ui-tooling-preview-android, ui-unit, ui-unit-android, ui-util, ui-util-android |
| `androidx.compose` | compose-bom |
| `androidx.concurrent` | concurrent-futures |
| `androidx.core` | core, core-ktx, core-viewtree |
| `androidx.customview` | customview-poolingcontainer |
| `androidx.documentfile` | documentfile |
| `androidx.dynamicanimation` | dynamicanimation |
| `androidx.emoji2` | emoji2 |
| `androidx.graphics` | graphics-path |
| `androidx.interpolator` | interpolator |
| `androidx.legacy` | legacy-support-core-utils |
| `androidx.lifecycle` | lifecycle-common, lifecycle-common-java8, lifecycle-common-jvm, lifecycle-livedata, lifecycle-livedata-core, lifecycle-livedata-core-ktx, lifecycle-process, lifecycle-runtime, lifecycle-runtime-android, lifecycle-runtime-compose, lifecycle-runtime-compose-android, lifecycle-runtime-ktx, lifecycle-runtime-ktx-android, lifecycle-service, lifecycle-viewmodel, lifecycle-viewmodel-android, lifecycle-viewmodel-compose, lifecycle-viewmodel-compose-android, lifecycle-viewmodel-ktx, lifecycle-viewmodel-savedstate, lifecycle-viewmodel-savedstate-android |
| `androidx.loader` | loader |
| `androidx.localbroadcastmanager` | localbroadcastmanager |
| `androidx.navigation` | navigation-common, navigation-common-ktx, navigation-compose, navigation-runtime, navigation-runtime-ktx |
| `androidx.navigationevent` | navigationevent, navigationevent-android, navigationevent-compose, navigationevent-compose-android |
| `androidx.print` | print |
| `androidx.profileinstaller` | profileinstaller |
| `androidx.room` | room-common, room-common-jvm, room-ktx, room-runtime, room-runtime-android |
| `androidx.savedstate` | savedstate, savedstate-android, savedstate-compose, savedstate-compose-android, savedstate-ktx |
| `androidx.security` | security-crypto |
| `androidx.sqlite` | sqlite, sqlite-android, sqlite-framework, sqlite-framework-android |
| `androidx.startup` | startup-runtime |
| `androidx.tracing` | tracing |
| `androidx.transition` | transition |
| `androidx.versionedparcelable` | versionedparcelable |
| `androidx.window` | window, window-core, window-core-android |
| `androidx.work` | work-runtime, work-runtime-ktx |
| `com.google.code.gson` | gson |
| `com.google.crypto.tink` | tink-android |
| `com.google.guava` | listenablefuture |
| `com.squareup.okhttp3` | logging-interceptor, okhttp |
| `com.squareup.okio` | okio, okio-jvm |
| `com.squareup.retrofit2` | converter-gson, retrofit |
| `org.jetbrains.kotlin` | kotlin-stdlib, kotlin-stdlib-common, kotlin-stdlib-jdk7, kotlin-stdlib-jdk8 |
| `org.jetbrains.kotlinx` | kotlinx-coroutines-android, kotlinx-coroutines-bom, kotlinx-coroutines-core, kotlinx-coroutines-core-jvm, kotlinx-serialization-bom, kotlinx-serialization-core, kotlinx-serialization-core-jvm |
| `org.jetbrains` | annotations |
| `org.jspecify` | jspecify |
