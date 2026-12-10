FROM gcc:14

WORKDIR /app
COPY . /app

RUN g++ -std=c++17 -O2 -Wall -Wextra -pedantic src/main.cpp -o /app/tinycpp

RUN apt-get update && apt-get install -y python3 python3-pip && \
    pip3 install --break-system-packages flask gunicorn

EXPOSE 10000

CMD ["gunicorn", "--bind", "0.0.0.0:10000", "--workers", "2", "--timeout", "10", "server:app"]
