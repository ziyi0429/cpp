cmake_minimum_required(VERSION 3.16)
project(tinycpp LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_executable(tinycpp src/main.cpp)
target_compile_options(tinycpp PRIVATE -Wall -Wextra -Wpedantic)
