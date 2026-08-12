/*
 * RYLR998 LoRa radio device driver.
 *
 * Copyright (c) 2025-2026 Bora Eryilmaz
 */

#ifndef RYLR_H
#define RYLR_H

#include <cstdint>

#include "usart.h"

class rylr998 {
public:
    rylr998(Serial& usart);
    ~rylr998();

    uint8_t test();
    uint8_t reset();
    uint8_t factory_reset();
    uint8_t get_id(char* uid);
    uint8_t get_version(char* version);

    uint8_t get_mode(uint16_t& mode);
    uint8_t set_mode(uint16_t mode);

    uint8_t get_baud_rate(uint32_t& baud);
    uint8_t set_baud_rate(uint32_t baud);

    uint8_t get_frequency(uint32_t& frequency);
    uint8_t set_frequency(uint32_t frequency, bool memorize);

    uint8_t get_parameters(uint16_t& spreading_factor, uint16_t& bandwidth, uint16_t& coding_rate, uint16_t& preamble);
    uint8_t set_parameters(uint16_t spreading_factor, uint16_t bandwidth, uint16_t coding_rate, uint16_t preamble);

    uint8_t get_address(uint16_t& address);
    uint8_t set_address(uint16_t address);

    uint8_t get_network_id(uint16_t& network_id);
    uint8_t set_network_id(uint16_t network_id);

    uint8_t get_password(char* password);
    uint8_t set_password(const char* password);

    uint8_t get_power(uint16_t& power);
    uint8_t set_power(uint16_t power);

    uint8_t send_data(uint16_t address, const char* msg);

    uint8_t query(const char* query);
    uint8_t command(const char* cmd);

private:
    Serial& _usart;
    char _buffer[64]{};

    uint8_t read(char* buffer);
    uint8_t write(const char* buffer);

    // RYLR998 commands
    static constexpr char ADDRESS[] = "AT+ADDRESS";
    static constexpr char BAND[] = "AT+BAND";
    static constexpr char CPIN[] = "AT+CPIN";
    static constexpr char CRFOP[] = "AT+CRFOP";
    static constexpr char FACTORY[] = "AT+FACTORY";
    static constexpr char IPR[] = "AT+IPR";
    static constexpr char MODE[] = "AT+MODE";
    static constexpr char NETWORKID[] = "AT+NETWORKID";
    static constexpr char PARAMETER[] = "AT+PARAMETER";
    static constexpr char RESET[] = "AT+RESET";
    static constexpr char SEND[] = "AT+SEND";
    static constexpr char TEST[] = "AT";
    static constexpr char UID[] = "AT+UID";
    static constexpr char VERSION[] = "AT+VER";
};

#endif
