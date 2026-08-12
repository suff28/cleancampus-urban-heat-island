/*
 * I2C API for STM32G031 and other I2C devices.
 *
 * Copyright (c) 2024-2026 Bora Eryilmaz
 */

#ifndef I2C_H
#define I2C_H

#include <stdint.h>

class i2c {
public:
  i2c();

  void open(void) const;
  void close(void) const;

  uint8_t read(uint8_t address, uint8_t* data, uint8_t size);
  uint8_t write(uint8_t address, const uint8_t* data, uint8_t size);
};

#endif
