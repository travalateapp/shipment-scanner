#!/bin/sh
# Checks the rules of the self-updating screens without a phone.
set -e; cd "$(dirname "$0")/.."; out=$(mktemp -d)
javac -d "$out" src/com/travalate/screens/ScreenStore.java test/StoreTest.java && java -cp "$out" StoreTest
