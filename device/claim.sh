#!/bin/bash
# Prints a one-time setup link for a new organizer login. Works for 30 minutes.
# Being able to run this over SSH is the proof of ownership, so keep the link private.
set -eu
umask 077
base=$HOME/.local/share/quantatracker
if [[ ! -d $base && -d $HOME/.local/share/fieldhouse ]]; then base=$HOME/.local/share/fieldhouse; fi
set -a
. "$base/data/unit.env"
set +a
cd "$base/current"
exec "$base/node/bin/node" --disable-warning=ExperimentalWarning server/pairing.mjs
