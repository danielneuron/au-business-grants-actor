FROM apify/actor-node:22

COPY package*.json ./
RUN npm --quiet set progress=false \
    && npm install --omit=dev --omit=optional \
    && echo "Installed NPM packages:" \
    && (npm list --omit=dev --all || true)

COPY . ./

RUN npm install --no-save typescript @types/node \
    && npm run build \
    && rm -rf node_modules/typescript node_modules/@types

CMD ["node", "dist/src/main.js"]
