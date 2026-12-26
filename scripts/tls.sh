#!/usr/bin/env bash
set -eu
umask 077
mkdir -p .tls
cd .tls
openssl req -new -newkey rsa:2048 -nodes -x509 -days 2 -keyout ca.key -out ca.crt -subj '/CN=kaimemo-local-ca' -addext basicConstraints=critical,CA:TRUE
openssl req -new -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj '/CN=127.0.0.1'
printf 'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > extensions
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 1 -extfile extensions
