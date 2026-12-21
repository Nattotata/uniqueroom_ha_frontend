# list available commands
default:
    just -l

# add shadcn components, e.g. `just add button card`
add +components:
    #!/usr/bin/env bash
    # shadcn-svelte can't resolve kit 3's `$app/tsconfig` yet,
    # so point it at the generated file while it runs
    set -e
    npx svelte-kit sync
    cp tsconfig.json /tmp/ha-sandbox-tsconfig.json
    trap 'cp /tmp/ha-sandbox-tsconfig.json tsconfig.json' EXIT
    sed -i 's#"$app/tsconfig"#"./node_modules/$app/tsconfig.json"#' tsconfig.json
    # --overwrite re-fetches shared deps like button,
    # safe because files in ui/ are never hand-edited
    npx shadcn-svelte@latest add {{components}} -y --overwrite </dev/null
    npx prettier --write src/lib/components/ui > /dev/null

# build for Home Assistant (served at /local/ha-sandbox)
build:
    npm run build

# copy the build into a Home Assistant config folder,
# e.g. `just deploy ~/Documents/repos/uniqueroom-rpi-main-server`
deploy dest:
    rsync -av --delete build/ "{{dest}}/www/ha-sandbox/"
