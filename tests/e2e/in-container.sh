#!/usr/bin/env bash
# Runs INSIDE the e2e harness (see Dockerfile.harness). Installs the packed CLI
# from npm, then drives it exactly the way a user does — no --engine flag, no
# local toolchain — and asserts on the PDFs that come back out of the container.
#
# Inputs (mounted read-only by run-e2e.sh):
#   /in/*.tgz        packed @druckform/core tarball
#   /in/image.tar    `docker save` of the druckform image under test
#   /in/consulting-kit  the consulting kit at the version the tests pin
#   /fixtures        tests/e2e/fixtures
# Output:
#   /out             PDFs + captured logs, copied back to the host
set -euo pipefail

IMAGE="${DRUCK_E2E_IMAGE:-druckform:e2e}"
WORK=/work/e2e
OUT=/out
# Deliberately OUTSIDE $WORK. collectMountDirs mounts the cwd plus the parents of
# --in/--out/--style plus the assets dir and the folders of the document's
# project; anything already under the cwd is covered by the cwd mount alone, so
# keeping these inside $WORK would make the project and --out mounts untestable
# — dropping them from collectMountDirs would not fail a single assertion.
ACME_PROJECT=/opt/druckform-acme
OUT_OUTSIDE=/opt/druckform-out

banner() { printf '\n=== %s ===\n' "$*"; }
fail() { printf '\nFAIL: %s\n' "$*" >&2; exit 1; }

# --- assertion helpers -------------------------------------------------------

# assert_contains <label> <file> <needle...>
assert_contains() {
  local label="$1" file="$2"; shift 2
  local needle
  for needle in "$@"; do
    grep -qF -- "$needle" "$file" || fail "$label: expected to find '$needle' in $file"
  done
  echo "  ok  $label contains: $*"
}

# assert_absent <label> <file> <needle...>
assert_absent() {
  local label="$1" file="$2"; shift 2
  local needle
  for needle in "$@"; do
    ! grep -qF -- "$needle" "$file" || fail "$label: '$needle' must NOT appear in $file"
  done
  echo "  ok  $label free of: $*"
}

# assert_json <label> <file> <node expression returning truthy>
assert_json() {
  local label="$1" file="$2" expr="$3"
  node -e "
    const fs = require('node:fs');
    const d = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
    if (!($expr)) {
      console.error('contract was: ' + JSON.stringify(d, null, 2));
      process.exit(1);
    }
  " "$file" || fail "$label: JSON assertion failed ($expr)"
  echo "  ok  $label: $expr"
}

# assert_pdf <pdf> <min-pages> -- <required text...> -- <forbidden text...>
assert_pdf() {
  local pdf="$1" minPages="$2"; shift 2
  [ -f "$pdf" ] || fail "$(basename "$pdf"): no PDF produced"
  [ "$(head -c 5 "$pdf")" = "%PDF-" ] || fail "$(basename "$pdf"): missing %PDF- magic"

  local pages
  pages="$(pdfinfo "$pdf" | awk '/^Pages:/ {print $2}')"
  [ -n "$pages" ] || fail "$(basename "$pdf"): pdfinfo reported no page count"
  [ "$pages" -ge "$minPages" ] || fail "$(basename "$pdf"): $pages page(s), expected >= $minPages"
  echo "  ok  $(basename "$pdf"): valid PDF, $pages page(s)"

  # Paper size is a silent failure mode: the bundled templates emitted US Letter
  # for a long time because nothing set geometry and article defaults to
  # letterpaper. Nobody notices until it reaches a printer.
  local papersize
  papersize="$(pdfinfo "$pdf" | awk -F'[()]' '/^Page size:/ {print $2}')"
  [ "$papersize" = "A4" ] || fail "$(basename "$pdf"): page size is '$papersize', expected A4"
  echo "  ok  $(basename "$pdf"): A4"

  local txt="$OUT/$(basename "${pdf%.pdf}").txt"
  pdftotext "$pdf" "$txt"

  local mode=required
  local arg
  for arg in "$@"; do
    if [ "$arg" = "--" ]; then mode=forbidden; continue; fi
    if [ "$mode" = required ]; then
      assert_contains "$(basename "$pdf") text" "$txt" "$arg"
    else
      assert_absent "$(basename "$pdf") text" "$txt" "$arg"
    fi
  done
}

# Assertions every rendered PDF must satisfy, whatever the template.
# DRUCKFORMDIAGRAM is the diagram-fence placeholder from latex/composer.ts — if
# it reaches the PDF, the placeholder substitution regressed (this has shipped
# broken once already). ':::' or '\begin{' in the text layer means a directive
# or component silently failed to render.
UNIVERSAL_FORBIDDEN=(DRUCKFORMDIAGRAM ":::" "\\begin{" "??")

mkdir -p "$OUT"

# --- 1. install phase --------------------------------------------------------

banner "Harness: Node and Docker are present, render toolchain is NOT"
node -e 'const [maj] = process.versions.node.split(".").map(Number);
  if (maj < 22) { console.error("node " + process.versions.node + " < 22"); process.exit(1); }
  console.log("  ok  node " + process.versions.node);'
docker version --format '  ok  docker {{.Server.Version}} (nested daemon)'
for tool in tectonic mmdc java rsvg-convert; do
  if command -v "$tool" >/dev/null 2>&1; then
    fail "$tool is installed in the harness — that defeats the auto-detection test"
  fi
  echo "  ok  $tool absent (as intended)"
done

banner "Load the druckform image under test"
# Printed because "no space left on device" here is the most likely infrastructure
# failure: the nested daemon needs room for the whole image, and a vfs fallback
# needs several times that.
df -h /var/lib/docker | tail -1
docker load -i /in/image.tar
docker image inspect "$IMAGE" >/dev/null || fail "$IMAGE not present after docker load"
echo "  ok  $IMAGE loaded"

# The image is the only supported render backend, so it must carry every tool the
# renderer shells out to. Asserted directly rather than inferred from a failed
# render: `mmdc` was missing from the image for a while and it surfaced as an
# exit-127 "docker not found" from inside the container, which named nothing.
banner "The image carries the whole render toolchain"
for tool in tectonic rsvg-convert mmdc java dot; do
  docker run --rm --entrypoint sh "$IMAGE" -c "command -v $tool >/dev/null" \
    || fail "$IMAGE is missing '$tool' — renders that need it cannot work anywhere"
  echo "  ok  image has $tool"
done

banner "Install the CLI from the packed npm tarballs"
npm install -g --no-fund --no-audit /in/druckform-core-*.tgz
command -v druck >/dev/null || fail "druck is not on PATH after npm install -g"
command -v druckform >/dev/null || fail "druckform is not on PATH after npm install -g"
echo "  ok  druck -> $(command -v druck)"

PACKED_VERSION="$(node -e "
  const fs=require('node:fs'), p='/in/packed-version.txt';
  process.stdout.write(fs.readFileSync(p,'utf8').trim());
")"
CLI_VERSION="$(druck --version)"
[ "$CLI_VERSION" = "$PACKED_VERSION" ] \
  || fail "druck --version is '$CLI_VERSION', expected '$PACKED_VERSION'"
echo "  ok  druck --version = $CLI_VERSION"

# The bundled templates only reach a user through the `files` allowlist in
# packages/druckform/package.json. If `templates` ever falls out of that list,
# this is where it surfaces — not in someone's terminal.
banner "Bundled templates survived the npm pack -> install round-trip"
druck templates --json > "$OUT/templates.json"
assert_json "templates contract" "$OUT/templates.json" "d.schemaVersion === '1'"
assert_json "bundled templates" "$OUT/templates.json" \
  "['base','report','examples'].every(n => d.templates.some(t => t.name === n && t.origin === 'bundled'))"
druck components --template report --json > "$OUT/components-report.json"
assert_json "report components" "$OUT/components-report.json" \
  "d.components.some(c => c.name === 'infobox') && d.components.some(c => c.name === 'callout')"

# druckform ships no kit; the consulting kit is added for this user, as a user does.
# It asks for no permissions, so there is nothing to approve.
druck kit list --json > "$OUT/kits-none.json"
assert_json "no bundled kit" "$OUT/kits-none.json" \
  "d.schemaVersion === '1' && d.kits.length === 0"
banner "The consulting kit is added with druck kit add -g"
druck kit add -g file:/in/consulting-kit > "$OUT/kit-add-consulting.log" 2>&1 \
  || { cat "$OUT/kit-add-consulting.log" >&2; fail "druck kit add of the consulting kit failed"; }
druck kit list --json > "$OUT/kits.json"
assert_json "installed consulting kit" "$OUT/kits.json" \
  "d.kits.some(k => k.shortName === 'consulting' && k.components.includes('finding') && k.source === 'file:/in/consulting-kit' && k.approved === true)"

# --- 2. set up the render workspace -----------------------------------------

# Copied (not bind-mounted) so the render workdir is a plain directory in the
# harness filesystem — the same situation a user's project directory is in.
banner "Stage the fixture corpus into $WORK"
mkdir -p "$WORK/out" "$ACME_PROJECT/templates" "$OUT_OUTSIDE"
cp -r /fixtures/. "$WORK/"
# The custom template lives in a project of its own outside the cwd, with the
# document that uses it: only the project mount brings it into the container.
cp -r /fixtures/templates/. "$ACME_PROJECT/templates/"
printf 'template: acme\n' > "$ACME_PROJECT/druckform.yaml"
mv "$WORK/custom-document.md" "$ACME_PROJECT/"
rm -rf "$WORK/templates"
cd "$WORK"
echo "  ok  staged $(find "$WORK" "$ACME_PROJECT" -type f | wc -l) files"
echo "  ok  acme template in the project $ACME_PROJECT (outside the cwd)"

# defaultImage() resolves to ghcr.io/druckform/druckform:<installed version>,
# which does not exist for an unreleased version — point the relay at the image
# we just loaded instead.
export DRUCK_DOCKER_IMAGE="$IMAGE"

# --- 3. engine resolution ----------------------------------------------------

banner "engine=auto resolves to docker (no toolchain installed)"
druck render --template report --in document.md --style style.yaml \
  --assets assets --out "$WORK/out/auto.pdf" --json \
  > "$OUT/render-auto.json" 2> "$OUT/render-auto.stderr" \
  || { cat "$OUT/render-auto.stderr" >&2; cat "$OUT/render-auto.json" >&2; fail "auto-engine render failed"; }
assert_contains "auto probe report" "$OUT/render-auto.stderr" \
  "engine=auto → docker" "tectonic" "mmdc" "java" "rsvg-convert"
assert_json "auto render contract" "$OUT/render-auto.json" \
  "d.schemaVersion === '1' && d.status === 'ok' && d.pdf === '$WORK/out/auto.pdf'"

banner "engine=local fails with actionable guidance"
set +e
druck render --engine local --template report --in document.md --style style.yaml \
  --assets assets --out "$WORK/out/never.pdf" --json \
  > "$OUT/render-local.json" 2> "$OUT/render-local.stderr"
LOCAL_EXIT=$?
set -e
[ "$LOCAL_EXIT" -ne 0 ] || fail "--engine local unexpectedly succeeded without a toolchain"
cat "$OUT/render-local.json" "$OUT/render-local.stderr" > "$OUT/render-local.all"
assert_contains "local engine error" "$OUT/render-local.all" "not found" "DRUCK_ENGINE=docker"
echo "  ok  --engine local exited $LOCAL_EXIT"

banner "docker missing from PATH exits 127 with actionable guidance"
# PATH must contain ONLY the stub dir: docker lives in /usr/bin alongside node,
# so keeping /usr/bin on PATH would leave docker findable and defeat the test.
STUB_BIN="$(mktemp -d)"
for bin in node npm druck which; do
  ln -s "$(command -v "$bin")" "$STUB_BIN/$bin"
done
command -v docker >/dev/null && [ ! -e "$STUB_BIN/docker" ] \
  || fail "stub PATH setup is wrong — docker must be absent from $STUB_BIN"
set +e
env -i PATH="$STUB_BIN" HOME="$HOME" \
    DRUCK_ENGINE=docker DRUCK_DOCKER_IMAGE="$IMAGE" \
    "$STUB_BIN/druck" render --template report --in document.md --style style.yaml \
      --assets assets --out "$WORK/out/never.pdf" \
  > "$OUT/render-nodocker.log" 2>&1
NODOCKER_EXIT=$?
set -e
[ "$NODOCKER_EXIT" -eq 127 ] \
  || { cat "$OUT/render-nodocker.log" >&2; fail "expected exit 127 without docker, got $NODOCKER_EXIT"; }
assert_contains "missing docker message" "$OUT/render-nodocker.log" \
  "'docker' not found" "DRUCK_ENGINE=local"

# --- 4. render: bundled template --------------------------------------------

banner "Render a bundled template (--engine docker) end to end"
druck render --engine docker --template report --in document.md --style style.yaml \
  --assets assets --out "$WORK/out/report.pdf" --json \
  > "$OUT/render-report.json" 2> "$OUT/render-report.stderr" \
  || { cat "$OUT/render-report.stderr" >&2; cat "$OUT/render-report.json" >&2; fail "report render failed"; }
assert_json "report render contract" "$OUT/render-report.json" \
  "d.schemaVersion === '1' && d.status === 'ok'"
cp "$WORK/out/report.pdf" "$OUT/report.pdf"
assert_pdf "$OUT/report.pdf" 1 \
  "E2E Bundled Template Report" \
  "Key Finding" "Inner Box" "Heads Up" \
  "plain & code block" \
  "RawLatexMarker" \
  "10:30" "localhost:8080" \
  "A note" "A warning" "A danger" "A tip" \
  "Acme GmbH" "Analytical Engine" "DRAFT" "A framed box" \
  -- "${UNIVERSAL_FORBIDDEN[@]}"

# Diagram labels are real glyphs in the output, not raster: mermaid.ts forces
# htmlLabels:false so Mermaid emits SVG <text>, and both renderers go
# SVG -> rsvg-convert -f pdf. If the labels are missing, the diagram rendered as
# an empty box — which is what the htmlLabels regression looked like.
banner "Both diagram engines produced text-bearing graphics"
assert_contains "mermaid labels" "$OUT/report.txt" "Start" "Decision" "Accept" "Reject"
assert_contains "plantuml labels" "$OUT/report.txt" "Alice" "Bob" "Hello"

banner "The image renders with no network access"
# The prewarm doc must cache every package a bundled render pulls, or documents
# fail outright in an offline or sandboxed environment.
# --engine local (rather than the default auto): we're already running the
# image's own toolchain directly, and --network none rules out a docker relay
# anyway. This also keeps engine-probe chatter off stdout, since --json's
# output must stay pure JSON for assert_json to parse.
docker run --rm --network none \
  -v "$WORK:$WORK" -w "$WORK" "$IMAGE" \
  render --engine local --template report --in document.md --style style.yaml \
  --assets assets --out "$WORK/out/offline.pdf" --json \
  > "$OUT/render-offline.json" 2>&1 \
  || { cat "$OUT/render-offline.json" >&2; fail "offline render failed — prewarm cache incomplete"; }
assert_json "offline render contract" "$OUT/render-offline.json" \
  "d.status === 'ok'"

# --- 5. render: custom template from a project's templates/ -----------------

# The template only reaches the container because collectMountDirs adds the
# folders of the document's project to the identity mounts.
banner "Custom template is discovered in the project's templates/"
(cd "$ACME_PROJECT" && druck templates --json) > "$OUT/templates-user.json"
assert_json "project template discovered" "$OUT/templates-user.json" \
  "d.templates.some(t => t.name === 'acme' && t.origin === 'user' && t.extends === 'report')"
(cd "$ACME_PROJECT" && druck components --template acme --json) > "$OUT/components-acme.json"
assert_json "auto-discovered components" "$OUT/components-acme.json" \
  "['acme-panel','acme-stamp','acme-badge','acme-logo'].every(n => d.components.some(c => c.name === n))"
assert_json "a component of base cannot be removed, so callout stays" "$OUT/components-acme.json" \
  "d.components.some(c => c.name === 'callout')"

banner "druck doctor validates the custom template"
(cd "$ACME_PROJECT" && druck doctor --template acme --json) > "$OUT/doctor-acme.json"
assert_json "doctor clean" "$OUT/doctor-acme.json" "d.ok === true && d.findings.length === 0"

banner "Render the custom template through the relay"
# --out points outside the cwd too, so this render depends on both the
# project mount and the --out parent mount.
druck render --template acme --in "$ACME_PROJECT/custom-document.md" --style style.yaml \
  --assets assets --out "$OUT_OUTSIDE/acme.pdf" --json \
  > "$OUT/render-acme.json" 2> "$OUT/render-acme.stderr" \
  || { cat "$OUT/render-acme.stderr" >&2; cat "$OUT/render-acme.json" >&2; fail "acme render failed"; }
assert_json "acme render contract" "$OUT/render-acme.json" \
  "d.schemaVersion === '1' && d.status === 'ok'"
cp "$OUT_OUTSIDE/acme.pdf" "$OUT/acme.pdf"
assert_pdf "$OUT/acme.pdf" 1 \
  "Acme Custom Template Report" \
  "Acme Internal" \
  "ACMEBADGE" "ACMESTAMP" "ACMEPANEL" "ACMELOGO" "ACMETABLE" "ACMEHR" \
  "Inherited Infobox" \
  "RawLatexMarker" \
  "10:30" "localhost:8080" \
  -- "${UNIVERSAL_FORBIDDEN[@]}"

# The document names its template and kit itself: `template: base`, `use: [consulting]`.
banner "The consulting kit renders, and generates its findings index"
druck render --in consulting-document.md --style style.yaml \
  --assets assets --out "$WORK/out/consulting.pdf" --json \
  > "$OUT/render-consulting.json" 2> "$OUT/render-consulting.stderr" \
  || { cat "$OUT/render-consulting.stderr" >&2; cat "$OUT/render-consulting.json" >&2; \
       fail "consulting render failed"; }
assert_json "consulting render contract" "$OUT/render-consulting.json" \
  "d.schemaVersion === '1' && d.status === 'ok' && d.warnings === undefined"
cp "$WORK/out/consulting.pdf" "$OUT/consulting.pdf"
# Everything below except the index check is genuinely unambiguous evidence for
# its own component (Impact/Evidence/Recommendation only appear inside a
# finding body; Methodology only inside the appendix; Executive Summary is the
# exec-summary heading) -- whole-document pdftotext is fine for these.
assert_pdf "$OUT/consulting.pdf" 2 \
  "Executive Summary" "Impact" "Evidence" "Recommendation" \
  "Methodology" \
  -- "${UNIVERSAL_FORBIDDEN[@]}"

# One chart of every type is in the fixture: each caption proves its chart compiled
# in the image (pgfplots/TikZ are prewarmed), RISK1 proves the risk-matrix cells and
# key were typeset, and "15.5" the show-data table of the CSV line chart (the value
# appears nowhere else: the plot prints no values).
assert_pdf "$OUT/consulting.pdf" 2 \
  "E2E bar chart" "E2E line chart" "E2E pie chart" "E2E scatter chart" \
  "E2E radar chart" "E2E risk matrix" "E2E waterfall chart" "RISK1" "15.5" \
  -- "${UNIVERSAL_FORBIDDEN[@]}"

# Code: a highlighted fence, a ::code file and an inline span with a language, each
# with a mark that appears nowhere else. They prove fvextra compiled in the image
# (it is prewarmed) and that the file was read relative to the document.
assert_pdf "$OUT/consulting.pdf" 2 \
  "E2E_CODE_MARK" "E2E_FILE_MARK" "E2E_INLINE_MARK" \
  -- "${UNIVERSAL_FORBIDDEN[@]}"

# The id/severity/title strings above are NOT safe evidence for the *index*:
# finding.ts prints its own id, severity label and title in the finding's own
# header line, so if \@starttoc silently read the wrong aux extension, or
# \addcontentsline entries were dropped, the index would render as a bare
# "Findings Summary" heading with nothing under it -- and a whole-document
# assertion would still pass, because the finding bodies on page 2 supply
# every one of those strings anyway. Scope this check to page 1, where the
# fixture's ::pagebreak places the generated index and nothing else, so the
# assertion can only pass if \listoffindings actually populated it.
INDEX_TXT="$OUT/consulting-index.txt"
pdftotext -f 1 -l 1 "$OUT/consulting.pdf" "$INDEX_TXT"
assert_contains "consulting.pdf index (page 1)" "$INDEX_TXT" \
  "Findings Summary" \
  "F_01" "F-02" \
  "High" "Medium" \
  "Secrets recoverable from CI logs" "No dependency pinning"

# And the "??" check in UNIVERSAL_FORBIDDEN above only proves the
# :ref[F_01]{kind=finding} cross-reference did not dangle -- not that it
# resolved to the right thing. A \ref that silently resolved to a page number
# instead of the finding's id would pass every check above while still being
# wrong (this exact mistake happened earlier in this template's development).
assert_contains "consulting.pdf text" "$OUT/consulting.txt" \
  "Remediation for F_01 is tracked separately"

# The template 'consulting' is gone; the kit's components come with `use:`. Naming it fails.
banner "The removed template 'consulting' is an unknown template"
cat > "$WORK/consulting-old.md" <<'EOF'
---
title: Old template name
---

:::finding{severity="low" id="F-01" title="Old name"}
Body
:::
EOF
if druck render --template consulting --in consulting-old.md \
  --out "$WORK/out/consulting-old.pdf" --json \
  > "$OUT/render-consulting-old.json" 2> "$OUT/render-consulting-old.stderr"; then
  cat "$OUT/render-consulting-old.json" >&2
  fail "render with the removed template 'consulting' succeeded"
fi
assert_json "removed template contract" "$OUT/render-consulting-old.json" \
  "d.status === 'error' && d.pdf === null && d.error.summary === \"Template not found: 'consulting'\""

# --- 6. render: a project, with only the document named ----------------------

# Outside $WORK, so nothing but the project mount brings druckform.yaml and the
# folders next to it into the container when the current folder is elsewhere.
banner "A project renders with only the document named"
PROJECT=/opt/druckform-project
cp -r /fixtures/project "$PROJECT"

# assert_project_render <label> <current folder> <document>
assert_project_render() {
  local label="$1" from="$2" document="$3"
  local pdf="$PROJECT/2026/offer.pdf" log="$OUT/render-$1.log"
  (cd "$from" && druck render "$document") > "$log" 2>&1 \
    || { cat "$log" >&2; fail "render of $document in $from failed"; }
  assert_contains "$label log" "$log" "project: $PROJECT/druckform.yaml"
  [ -f "$pdf" ] || fail "$label: no PDF next to the document"
  # Moved, so the next render cannot pass with this PDF.
  mv "$pdf" "$OUT/$label.pdf"
  assert_pdf "$OUT/$label.pdf" 1 \
    "Scope of the offer" "PROJECTTEMPLATE" "PROJECTSIGNATURE Ada Lovelace" \
    -- "${UNIVERSAL_FORBIDDEN[@]}"
}
assert_project_render project-root "$PROJECT" 2026/offer.md
assert_project_render project-subfolder "$PROJECT/2026" offer.md
assert_project_render project-outside "$WORK" "$PROJECT/2026/offer.md"

# --- 7. LaTeX runs contained -------------------------------------------------

# The image sets DRUCKFORM_LATEX_CONTAINMENT=landlock: Tectonic may read only the
# system folders and the files the render uses, and write only to its work folder
# and cache. secret.txt and keep.txt sit next to the document, in a folder the
# relay mounts, so only the containment keeps raw LaTeX away from them.
banner "LaTeX cannot read other files"
echo "E2E-SECRET-7f3a" > "$WORK/secret.txt"
echo "E2E-KEEP-original" > "$WORK/keep.txt"
cat > "$WORK/contain-read.md" <<EOF
---
title: Containment read
---

:::raw{format=latex}
\newread\druckformsecret
\openin\druckformsecret=$WORK/secret.txt\relax
\ifeof\druckformsecret READ-BLOCKED\else\read\druckformsecret to\druckformline \druckformline\fi
\closein\druckformsecret
:::
EOF
druck render --template base --in contain-read.md --out "$WORK/out/contain-read.pdf" \
  > "$OUT/render-contain-read.log" 2>&1 \
  || { cat "$OUT/render-contain-read.log" >&2; fail "contain-read render failed"; }
pdftotext "$WORK/out/contain-read.pdf" "$OUT/contain-read.txt"
assert_absent "contain-read.pdf text" "$OUT/contain-read.txt" "E2E-SECRET-7f3a"
assert_contains "contain-read.pdf text" "$OUT/contain-read.txt" "READ-BLOCKED"

banner "LaTeX cannot write outside its work folder"
cat > "$WORK/contain-write.md" <<EOF
---
title: Containment write
---

:::raw{format=latex}
\newwrite\druckformkeep
\immediate\openout\druckformkeep=$WORK/keep.txt\relax
\immediate\write\druckformkeep{E2E-KEEP-overwritten}
\immediate\closeout\druckformkeep
Written.
:::
EOF
set +e
druck render --template base --in contain-write.md --out "$WORK/out/contain-write.pdf" \
  > "$OUT/render-contain-write.log" 2>&1
WRITE_EXIT=$?
set -e
[ "$WRITE_EXIT" -ne 0 ] \
  || { cat "$OUT/render-contain-write.log" >&2; fail "a render that writes outside its work folder succeeded"; }
echo "  ok  exited $WRITE_EXIT"
# The refusal must come from Landlock, not from some other LaTeX error.
cp "$WORK/out/contain-write.druck.log" "$OUT/contain-write.druck.log" \
  || fail "contain-write: no LaTeX log next to the PDF"
assert_contains "contain-write LaTeX log" "$OUT/contain-write.druck.log" "Permission denied"
assert_contains "keep.txt" "$WORK/keep.txt" "E2E-KEEP-original"
assert_absent "keep.txt" "$WORK/keep.txt" "E2E-KEEP-overwritten"

banner "Contained LaTeX still downloads a missing package"
# This probe would also pass uncontained: it guards that containment does not
# break Tectonic's package downloads and cache writes.
cat > "$WORK/contain-download.md" <<'EOF'
---
title: Containment download
---

:::raw{format=latex}
\IfFileExists{lipsum.sty}{DOWNLOAD-OK}{DOWNLOAD-FAILED}
:::
EOF
druck render --template base --in contain-download.md --out "$WORK/out/contain-download.pdf" \
  > "$OUT/render-contain-download.log" 2>&1 \
  || { cat "$OUT/render-contain-download.log" >&2; fail "contain-download render failed"; }
pdftotext "$WORK/out/contain-download.pdf" "$OUT/contain-download.txt"
assert_contains "contain-download.pdf text" "$OUT/contain-download.txt" "DOWNLOAD-OK"

# --- 7b. project code runs restricted ----------------------------------------

# The image runs Node 26, whose permission model blocks the network for code that
# did not declare it. The host checks the approval before relaying, and the image
# reads the same approvals file, mounted read-only.
banner "Project code without 'network' cannot open a socket"
NETPROJ=/opt/druckform-net
mkdir -p "$NETPROJ/components"
echo "template: base" > "$NETPROJ/druckform.yaml"
cat > "$NETPROJ/components/net.ts" <<'EOF'
import net from "node:net";
import { z } from "zod";
// Nothing listens on port 9: a refused connection still shows the socket was allowed.
const result = await new Promise((resolve, reject) => {
  const s = net.connect(9, "127.0.0.1");
  s.on("connect", () => { s.destroy(); resolve("NET-OK"); });
  s.on("error", (err) => (err.code === "ECONNREFUSED" ? resolve("NET-OK") : reject(err)));
});
export const schema = z.object({});
export const meta = { name: "net", description: "Opens a socket.", acceptsChildren: false, form: "leaf" };
export const render = (_p, _c, ctx) => `${result} ${String(ctx.permissions.network)}`;
EOF
printf -- '---\ntitle: Network\n---\n\n::net\n' > "$NETPROJ/net.md"
set +e
(cd "$NETPROJ" && druck render net.md) > "$OUT/render-net-denied.log" 2>&1
NET_EXIT=$?
set -e
[ "$NET_EXIT" -ne 0 ] \
  || { cat "$OUT/render-net-denied.log" >&2; fail "project code opened a socket without 'network'"; }
assert_contains "net-denied log" "$OUT/render-net-denied.log" \
  "permission 'network'" "$NETPROJ/druckform.yaml"
[ ! -f "$NETPROJ/net.pdf" ] || fail "net-denied: a PDF was written"

banner "Declared 'network' is refused on the host until approved"
printf 'template: base\npermissions:\n  network: true\n' > "$NETPROJ/druckform.yaml"
set +e
(cd "$NETPROJ" && druck render net.md) > "$OUT/render-net-unapproved.log" 2>&1
UNAPPROVED_EXIT=$?
set -e
[ "$UNAPPROVED_EXIT" -eq 1 ] \
  || { cat "$OUT/render-net-unapproved.log" >&2; fail "an unapproved project rendered (exit $UNAPPROVED_EXIT)"; }
assert_contains "net-unapproved log" "$OUT/render-net-unapproved.log" "druck approve" "$NETPROJ"

banner "Approved 'network' opens a socket in the image"
mkdir -p "$HOME/.druckform"
cat > "$HOME/.druckform/approvals.yaml" <<EOF
projects:
  $NETPROJ:
    network: true
    readProject: false
    writeProject: false
    programs: false
    env: []
EOF
(cd "$NETPROJ" && druck render net.md) > "$OUT/render-net-approved.log" 2>&1 \
  || { cat "$OUT/render-net-approved.log" >&2; fail "approved network render failed"; }
mv "$NETPROJ/net.pdf" "$OUT/net-approved.pdf"
assert_pdf "$OUT/net-approved.pdf" 1 "NET-OK true" -- "${UNIVERSAL_FORBIDDEN[@]}"
rm -f "$HOME/.druckform/approvals.yaml"

banner "Project code without 'readProject' cannot read other files"
READPROJ=/opt/druckform-read
mkdir -p "$READPROJ/components"
echo "template: base" > "$READPROJ/druckform.yaml"
cat > "$READPROJ/components/peek.ts" <<'EOF'
import fs from "node:fs";
import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "peek", description: "Reads a file.", acceptsChildren: false, form: "leaf" };
export const render = () => `HOST-${fs.readFileSync("/etc/hostname", "utf8").trim()}`;
EOF
printf -- '---\ntitle: Read\n---\n\n::peek\n' > "$READPROJ/peek.md"
set +e
(cd "$READPROJ" && druck render peek.md) > "$OUT/render-read-denied.log" 2>&1
READ_EXIT=$?
set -e
[ "$READ_EXIT" -ne 0 ] \
  || { cat "$OUT/render-read-denied.log" >&2; fail "project code read /etc/hostname without a permission"; }
assert_contains "read-denied log" "$OUT/render-read-denied.log" \
  "permission 'readProject'" "$READPROJ/druckform.yaml"
[ ! -f "$READPROJ/peek.pdf" ] || fail "read-denied: a PDF was written"

# --- 7c. installed kits -------------------------------------------------------

# A kit packed with `npm pack` (its library bundled through bundleDependencies), added
# with `druck kit add` into a temporary druckform home. The relay passes that home to
# the image and mounts the kit's cache folder, the approvals file and the kit list.
banner "A .tgz kit is added with druck kit add"
export DRUCKFORM_HOME=/opt/druckform-home
KITPROJ=/opt/druckform-kitproj
KITSRC=/opt/druckform-stamp-kit
mkdir -p "$DRUCKFORM_HOME" "$KITPROJ/vendor"
cp -r /fixtures/stamp-kit/. "$KITSRC/"
mkdir -p "$KITSRC/node_modules/e2e-stamp-lib"
cp -r /fixtures/stamp-kit-lib/. "$KITSRC/node_modules/e2e-stamp-lib/"
# The kit supports the druckform version under test.
node -e '
  const fs = require("node:fs"), file = process.argv[1];
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  pkg.druckform.versions = [process.argv[2].split(".").slice(0, 2).join(".")];
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
' "$KITSRC/package.json" "$CLI_VERSION"
(cd "$KITSRC" && npm pack --silent --pack-destination "$KITPROJ/vendor") > "$OUT/kit-pack.log"
KITTGZ="$KITPROJ/vendor/e2e-stamp-kit-1.0.0.tgz"
[ -f "$KITTGZ" ] || { cat "$OUT/kit-pack.log" >&2; fail "npm pack wrote no $KITTGZ"; }
tar -tzf "$KITTGZ" | grep -q "package/node_modules/e2e-stamp-lib/index.js" \
  || fail "the packed kit does not bundle its library"
echo "  ok  the packed kit bundles its library"
echo "template: base" > "$KITPROJ/druckform.yaml"
(cd "$KITPROJ" && druck kit add ./vendor/e2e-stamp-kit-1.0.0.tgz --alias stamp) \
  > "$OUT/kit-add.log" 2>&1 \
  || { cat "$OUT/kit-add.log" >&2; fail "druck kit add failed"; }
assert_contains "druckform.yaml" "$KITPROJ/druckform.yaml" "@e2e/stamp-kit"
assert_contains "druckform.lock" "$KITPROJ/druckform.lock" "@e2e/stamp-kit" "integrity"
assert_contains "kit-add log" "$OUT/kit-add.log" "druck approve"
printf -- '---\ntitle: Kit\nuse: [stamp]\n---\n\n::stamp\n' > "$KITPROJ/stamp.md"
printf -- '---\ntitle: Kit\nuse: [stamp]\n---\n\n::peek\n' > "$KITPROJ/peek.md"

banner "An unapproved kit is refused on the host"
set +e
(cd "$KITPROJ" && KIT_TOKEN=e2e-secret druck render stamp.md --json) \
  > "$OUT/render-kit-unapproved.json" 2> "$OUT/render-kit-unapproved.stderr"
KIT_UNAPPROVED_EXIT=$?
set -e
[ "$KIT_UNAPPROVED_EXIT" -eq 1 ] \
  || { cat "$OUT/render-kit-unapproved.json" "$OUT/render-kit-unapproved.stderr" >&2; fail "an unapproved kit rendered (exit $KIT_UNAPPROVED_EXIT)"; }
assert_json "kit refusal contract" "$OUT/render-kit-unapproved.json" \
  "d.status === 'error' && d.error.summary.includes(\"Kit '@e2e/stamp-kit'\") && d.error.summary.includes('druck approve')"
[ ! -f "$KITPROJ/stamp.pdf" ] || fail "kit-unapproved: a PDF was written"

banner "An approved kit renders in the image, with its library and its variable"
KITORIGIN="file:$(realpath "$KITTGZ")"
cat > "$DRUCKFORM_HOME/approvals.yaml" <<APPROVALS
kits:
  "@e2e/stamp-kit $KITORIGIN":
    network: false
    readProject: false
    writeProject: false
    programs: false
    env: [KIT_TOKEN]
APPROVALS
(cd "$KITPROJ" && KIT_TOKEN=e2e-secret druck render stamp.md) > "$OUT/render-kit.log" 2>&1 \
  || { cat "$OUT/render-kit.log" >&2; fail "approved kit render failed"; }
mv "$KITPROJ/stamp.pdf" "$OUT/kit-stamp.pdf"
assert_pdf "$OUT/kit-stamp.pdf" 1 "KIT-STAMP-e2e-secret" -- "${UNIVERSAL_FORBIDDEN[@]}"

banner "Kit code without 'readProject' cannot read other files"
set +e
(cd "$KITPROJ" && druck render peek.md) > "$OUT/render-kit-read-denied.log" 2>&1
KIT_READ_EXIT=$?
set -e
[ "$KIT_READ_EXIT" -ne 0 ] \
  || { cat "$OUT/render-kit-read-denied.log" >&2; fail "kit code read /etc/hostname without a permission"; }
assert_contains "kit-read-denied log" "$OUT/render-kit-read-denied.log" \
  "Kit '@e2e/stamp-kit' does not declare readProject." \
  "Ask its author to add it to \"druckform.permissions\" in the kit's package.json" \
  "or use another kit."
[ ! -f "$KITPROJ/peek.pdf" ] || fail "kit-read-denied: a PDF was written"
unset DRUCKFORM_HOME

# --- 7d. LaTeX packages of a kit ---------------------------------------------

# A kit that lists a LaTeX package outside the image's prewarmed set. The harness runs a
# nested Docker daemon and DRUCK_DOCKER_IMAGE names the loaded image, so `kit add` must build
# the derived image `druckform-latex:<hash>` and print "Prepared LaTeX packages ...". A render
# through Docker then runs in that image and does not warn that the packages are unprepared.
banner "A kit's LaTeX packages are prepared for Docker renders"
export DRUCKFORM_HOME=/opt/druckform-latex-home
LATEXKIT=/opt/druckform-latex-kit
LATEXPROJ=/opt/druckform-latex-proj
mkdir -p "$DRUCKFORM_HOME" "$LATEXPROJ"
cp -r /fixtures/latex-kit/. "$LATEXKIT/"
node -e '
  const fs = require("node:fs"), file = process.argv[1];
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  pkg.druckform.versions = [process.argv[2].split(".").slice(0, 2).join(".")];
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
' "$LATEXKIT/package.json" "$CLI_VERSION"
echo "template: base" > "$LATEXPROJ/druckform.yaml"
(cd "$LATEXPROJ" && druck kit add "$LATEXKIT") > "$OUT/kit-latex-add.log" 2>&1 \
  || { cat "$OUT/kit-latex-add.log" >&2; fail "druck kit add of a kit with LaTeX packages failed"; }
assert_contains "kit-latex-add log" "$OUT/kit-latex-add.log" \
  "Prepared LaTeX packages for Docker renders ("
docker image ls --format '{{.Repository}}' | grep -qx "druckform-latex" \
  || { cat "$OUT/kit-latex-add.log" >&2; fail "no druckform-latex image after the build line"; }
echo "  ok  a druckform-latex image exists"
printf -- '---\ntitle: LaTeX kit\n---\n\nText.\n' > "$LATEXPROJ/latex.md"
(cd "$LATEXPROJ" && druck render --engine docker latex.md) > "$OUT/render-latex-kit.log" 2>&1 \
  || { cat "$OUT/render-latex-kit.log" >&2; fail "render in the LaTeX kit project failed"; }
assert_absent "render-latex-kit log" "$OUT/render-latex-kit.log" "are not prepared for Docker"
unset DRUCKFORM_HOME

# --- 8. failure paths survive the relay -------------------------------------

banner "Invalid document is rejected through the relay"
set +e
druck render --template base --in invalid-document.md --style style.yaml \
  --assets assets --out "$WORK/out/invalid.pdf" --json \
  > "$OUT/render-invalid.json" 2> "$OUT/render-invalid.stderr"
INVALID_EXIT=$?
set -e
[ "$INVALID_EXIT" -ne 0 ] || fail "invalid document unexpectedly rendered"
assert_json "invalid render contract" "$OUT/render-invalid.json" \
  "d.status === 'error' && d.pdf === null && d.error.findings.length > 0"
[ ! -f "$WORK/out/invalid.pdf" ] || fail "a PDF was written for a document that failed to render"
echo "  ok  exited $INVALID_EXIT with findings and no PDF"

banner "Lint through the relay path agrees with render"
druck lint --template base --in invalid-document.md --style style.yaml --json \
  > "$OUT/lint-invalid.json" || true
assert_json "lint rejects" "$OUT/lint-invalid.json" "d.ok === false && d.findings.length > 0"
druck lint --in "$ACME_PROJECT/custom-document.md" --style style.yaml --json > "$OUT/lint-acme.json"
assert_json "lint accepts the custom template document" "$OUT/lint-acme.json" \
  "d.ok === true && d.findings.length === 0"

banner "All e2e checks passed"
