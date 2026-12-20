FROM node:22-alpine
WORKDIR /app
COPY server.js backup.js ./
ENV DATA_DIR=/data PORT=8080
RUN mkdir /data && chown node /data
VOLUME /data
EXPOSE 8080
USER node
CMD ["node", "server.js"]
