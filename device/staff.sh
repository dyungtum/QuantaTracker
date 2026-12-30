#!/bin/bash
set -eu
umask 077
base=$HOME/.local/share/quantatracker
if [[ ! -d $base && -d $HOME/.local/share/fieldhouse ]]; then base=$HOME/.local/share/fieldhouse; fi
cd "$base"
read -r -s -p "New password for $1 (14 or more characters): " STAFF_PASSWORD
echo
db=$PWD/data/quantatracker.sqlite
if [[ ! -f $db && -f $PWD/data/fieldhouse.sqlite ]]; then db=$PWD/data/fieldhouse.sqlite; fi
export STAFF_PASSWORD QUANTATRACKER_DB="$db"
node/bin/node current/server/accounts.mjs "$1" "$2"
echo "Saved $1"
