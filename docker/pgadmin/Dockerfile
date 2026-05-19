ARG PGADMIN_BASE_IMAGE=dpage/pgadmin4:latest
FROM ${PGADMIN_BASE_IMAGE}

COPY --chown=pgadmin:root --chmod=0644 servers.json /pgadmin4/servers.json
COPY --chown=pgadmin:root --chmod=0600 pgpass /pgpass
