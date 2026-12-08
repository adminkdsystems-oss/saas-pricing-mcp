FROM apify/actor-node:20

COPY --chown=myuser:myuser package*.json ./
RUN npm --quiet set progress=false \
    && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund \
    && npm cache clean --force

COPY --chown=myuser:myuser . ./

CMD ["node", "src/main.js"]