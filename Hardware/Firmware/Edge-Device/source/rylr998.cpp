/*
 * RYLR998 Lora radio device driver.
 *
 * Copyright (c) 2025-2026 Bora Eryilmaz
 */

#include <cstring>
#include <cstdio>

#include "rylr998.h"
#include "util.h"

rylr998::rylr998(Serial& usart) : _usart(usart) {
}

rylr998::~rylr998() {
}

uint8_t rylr998::test() {
    command(TEST);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::reset() {
    command(RESET);
    read(_buffer);
    return (strcmp(_buffer, "+RESET\r+READY") == 0) ? 0 : -1;
}

uint8_t rylr998::factory_reset() {
    command(FACTORY);
    read(_buffer);
    return (strcmp(_buffer, "+FACTORY") == 0) ? 0 : -1;
}

uint8_t rylr998::get_id(char* uid) {
    query(UID);
    read(_buffer);
    return (sscanf(_buffer, "+UID=%s", uid) == 1) ? 0 : -1;
}

uint8_t rylr998::get_version(char* version) {
    query(VERSION);
    read(_buffer);
    return (sscanf(_buffer, "+VER=%s", version) == 1) ? 0 : -1;
}


uint8_t rylr998::get_mode(uint16_t& mode) {
    query(MODE);
    read(_buffer);
    return (sscanf(_buffer, "+MODE=%hu", &mode) == 1) ? 0 : -1;
}

uint8_t rylr998::set_mode(uint16_t mode) {
    sprintf(_buffer, "%s=%d", MODE, mode);
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::get_baud_rate(uint32_t& baud) {
    query(IPR);
    read(_buffer);
    return (sscanf(_buffer, "+IPR=%lu", &baud) == 1) ? 0 : -1;
}

uint8_t rylr998::set_baud_rate(uint32_t baud) {
    sprintf(_buffer, "%s=%ld", IPR, baud);
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::get_frequency(uint32_t& frequency) {
    query(BAND);
    read(_buffer);
    return (sscanf(_buffer, "+BAND=%lu", &frequency) == 1) ? 0 : -1;
}

uint8_t rylr998::set_frequency(uint32_t frequency, bool memorize) {
    if (memorize) {
        sprintf(_buffer, "%s=%ld,M", BAND, frequency);
    } else {
        sprintf(_buffer, "%s=%ld", BAND, frequency);
    }
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::get_parameters(uint16_t& spreading_factor, uint16_t& bandwidth, uint16_t& coding_rate, uint16_t& preamble) {
    query(PARAMETER);
    read(_buffer);
    return (sscanf(_buffer, "+PARAMETER=%hu,%hu,%hu,%hu", &spreading_factor, &bandwidth, &coding_rate, &preamble) == 1) ? 0 : -1;
}

uint8_t rylr998::set_parameters(uint16_t spreading_factor, uint16_t bandwidth, uint16_t coding_rate, uint16_t preamble) {
    sprintf(_buffer, "%s=%hu,%hu,%hu,%hu", PARAMETER, spreading_factor, bandwidth, coding_rate, preamble);
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::get_address(uint16_t& address) {
    query(ADDRESS);
    read(_buffer);
    return (sscanf(_buffer, "+ADDRESS=%hu", &address) == 1) ? 0 : -1;
}

uint8_t rylr998::set_address(uint16_t address) {
    sprintf(_buffer, "%s=%d", ADDRESS, address);
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::get_network_id(uint16_t& network_id) {
    query(NETWORKID);
    read(_buffer);
    return (sscanf(_buffer, "+NETWORKID=%hu", &network_id) == 1) ? 0 : -1;
}

uint8_t rylr998::set_network_id(uint16_t network_id) {
    sprintf(_buffer, "%s=%d", NETWORKID, network_id);
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::get_password(char* password) {
    query(CPIN);
    read(_buffer);
    return (sscanf(_buffer, "+CPIN=%[0-9a-zA-Z! ]s", password) == 1) ? 0 : -1;
}

uint8_t rylr998::set_password(const char* password) {
    sprintf(_buffer, "%s=%s", CPIN, password);
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}

uint8_t rylr998::get_power(uint16_t& power) {
    query(CRFOP);
    read(_buffer);
    return (sscanf(_buffer, "+CRFOP=%hu", &power) == 1) ? 0 : -1;
}

uint8_t rylr998::set_power(uint16_t power) {
    sprintf(_buffer, "%s=%d", CRFOP, power);
    command(_buffer);
    read(_buffer);
    return (strcmp(_buffer, "+OK") == 0) ? 0 : -1;
}


uint8_t rylr998::send_data(uint16_t address, const char* msg) {
    char buffer[255];
    sprintf(buffer, "%s=%d,%d,%s", SEND, address, strlen(msg), msg);
    command(buffer);
    read(buffer);
    return (strcmp(buffer, "+OK") == 0) ? 0 : -1;
}


uint8_t rylr998::query(const char* query) {
    char buffer[64];
    sprintf(buffer, "%s?\r\n", query);
    return write(buffer);
}

uint8_t rylr998::command(const char* cmd) {
    char buffer[64];
    sprintf(buffer, "%s\r\n", cmd);
    return write(buffer);
}


uint8_t rylr998::read(char* message) {
    constexpr uint16_t timeout = 1000;
    uint32_t start_time = millis();
    uint32_t current_time = start_time;

    uint8_t ct = 0;
    char c;

    while (!_usart.is_empty() || ((current_time-start_time) < timeout)) {
        delay_ms(10);

        while (_usart.read(c) == 0) {
            message[ct++] = c;
        }

        if (message[ct-1] == '\n') {
            // LoRa device sends '\r\n' at end of responses.
            message[ct-2] = '\0'; // Overwrite with end of message marker.
            break;
        }

        current_time = millis();
    }
    return 0;
}

uint8_t rylr998::write(const char* buffer) {
    return _usart.write(buffer, strlen(buffer));
}
