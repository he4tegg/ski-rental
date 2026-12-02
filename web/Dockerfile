FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
# Szablon: nginx podstawia ${API_URL} przy starcie (lokalnie http://api:3000, w Azure adres aplikacji API).
ENV API_URL=http://api:3000
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
