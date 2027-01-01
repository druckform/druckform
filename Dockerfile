# ── Stage 1: Build ────────────────────────────────────────────────────────────
FROM node:26-trixie-slim AS builder

WORKDIR /build

# Install pnpm (Node 26 no longer ships corepack)
RUN npm install -g --no-fund --no-audit pnpm@9.13.2

# Copy workspace manifest files first for layer caching
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/druckform/package.json     ./packages/druckform/
COPY tsconfig.base.json ./

# Install all dependencies
RUN pnpm install --frozen-lockfile

# Copy source and build
COPY packages/ ./packages/
# The build copies druckform's own skill into the package (for `druck kit new --plugin --standalone`).
COPY claude-plugin/skills/druckform/ ./claude-plugin/skills/druckform/
COPY turbo.json biome.json ./

RUN pnpm turbo build

# Download PlantUML jar (version pinned for reproducibility)
RUN apt-get update && apt-get install -y --no-install-recommends wget ca-certificates \
    && wget -q -O /build/plantuml.jar \
       "https://github.com/plantuml/plantuml/releases/download/v1.2024.7/plantuml-mit-1.2024.7.jar" \
    && apt-get purge -y wget && rm -rf /var/lib/apt/lists/*

# ── Stage 2: Runtime ──────────────────────────────────────────────────────────
FROM node:26-trixie-slim AS runtime

# Layer 1: System packages (rarely change — thick layer but cached long-term)
RUN apt-get update && apt-get install -y --no-install-recommends \
    # JRE for PlantUML
    default-jre-headless \
    # Graphviz for PlantUML
    graphviz \
    # SVG → PDF conversion
    librsvg2-bin \
    # Chromium for mermaid-cli (headless)
    chromium \
    chromium-sandbox \
    # Fonts
    fonts-liberation \
    fonts-noto \
    # curl + zip for developer convenience inside the container
    curl \
    zip \
    unzip \
    # ca-certs for Tectonic download at build time
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Layer 2: Tectonic binary (arch-aware) + pre-warm TeX package cache.
# Tectonic downloads packages on first use; we pre-warm by compiling a minimal doc.
# TARGETARCH is set automatically by buildx per platform; fall back to the image's
# own arch so a plain `docker build` still works. Tectonic ships x86_64 and aarch64
# musl builds.
ARG TARGETARCH
RUN ARCH="${TARGETARCH:-$(dpkg --print-architecture)}" \
    && case "$ARCH" in \
         amd64) TECTONIC_ARCH=x86_64 ;; \
         arm64) TECTONIC_ARCH=aarch64 ;; \
         *) echo "unsupported architecture: $ARCH" >&2; exit 1 ;; \
       esac \
    && curl -fsSL \
       "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.15.0/tectonic-0.15.0-${TECTONIC_ARCH}-unknown-linux-musl.tar.gz" \
    | tar -xz -C /usr/local/bin/ \
    && chmod +x /usr/local/bin/tectonic

COPY docker/tectonic-prewarm.tex /tmp/prewarm.tex
# Pre-warm: compile once so the package bundle is cached in the image.
# --untrusted disables shell-escape (tectonic 0.15.0 flag name).
RUN tectonic --untrusted --keep-logs /tmp/prewarm.tex \
    && rm -f /tmp/prewarm.tex /tmp/prewarm.pdf

# Layer 3: mermaid-cli (provides `mmdc`) + PlantUML jar.
# mermaid-cli drives Puppeteer; PUPPETEER_SKIP_DOWNLOAD stops it fetching its own
# Chromium, since the apt chromium above is what PUPPETEER_EXECUTABLE_PATH points
# at. Version pinned like Tectonic and PlantUML for reproducible builds.
ENV PUPPETEER_SKIP_DOWNLOAD=true
RUN npm install -g --no-fund --no-audit @mermaid-js/mermaid-cli@11.16.0 \
    && npm cache clean --force \
    && mmdc --version

COPY --from=builder /build/plantuml.jar /usr/local/lib/plantuml.jar

# Layer 4: Bundled templates, styles, and schemas (change occasionally)
# Placed at /app/packages/druckform/templates/ so the CLI's path probe
# (../templates relative to dist/cli.js) resolves correctly.
COPY packages/druckform/templates/ /app/packages/druckform/templates/
COPY packages/druckform/styles/    /app/packages/druckform/styles/
COPY packages/druckform/schemas/   /app/packages/druckform/schemas/

# Layer 5: Built npm packages (change on every release)
COPY --from=builder /build/packages/druckform/dist/     /app/packages/druckform/dist/
COPY --from=builder /build/packages/druckform/package.json /app/packages/druckform/

# Install production node_modules inside the image
WORKDIR /app
COPY --from=builder /build/node_modules/ ./node_modules/
COPY --from=builder /build/packages/druckform/node_modules/     ./packages/druckform/node_modules/

# Symlink binaries into PATH
RUN ln -s /app/packages/druckform/dist/cli.js /usr/local/bin/druck \
    && chmod +x /usr/local/bin/druck \
    && ln -s /app/packages/druckform/dist/cli.js /usr/local/bin/druckform \
    && chmod +x /usr/local/bin/druckform

# Runtime environment
ENV PLANTUML_JAR=/usr/local/lib/plantuml.jar
# Tectonic runs under Landlock (setpriv from util-linux): it reads only the system
# folders and the files a render uses, and writes only to its work folder and cache.
ENV DRUCKFORM_LATEX_CONTAINMENT=landlock
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

# Working directory for user mounts
WORKDIR /work
RUN mkdir -p /work/templates /work/components /work/styles

ENTRYPOINT ["druck"]
CMD ["--help"]

# Fingerprint of the source that went into this image, so tests/e2e/run-e2e.sh
# can tell a current image from one that predates the code under test. Travels
# with the image, so it also covers images CI builds outside that script.
# Empty when the image was built by a plain `docker build`, which the e2e guard
# reports rather than silently trusting.
ARG DRUCKFORM_SOURCE_SHA=""
LABEL com.druckform.source-sha="$DRUCKFORM_SOURCE_SHA"
