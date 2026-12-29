#!/bin/sh
# Makes Travalate-portals.zip, which the Shipment Manager's button offers for download.
cd "$(dirname "$0")" && rm -f Travalate-portals.zip && T=$(mktemp -d) && mkdir "$T/Travalate-portals" && cp -r manifest.json ./*.js reader.html daily.html pdf "$T/Travalate-portals/" \
  && (cd "$T" && zip -qrX - Travalate-portals) > Travalate-portals.zip && rm -r "$T" && ls -l Travalate-portals.zip
