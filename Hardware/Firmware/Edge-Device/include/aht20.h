/*
 * AHT20 temperature and humidity sensor device driver.
 *
 * Copyright (c) 2025-2026 Bora Eryilmaz
 */

#ifndef AHT20_H
#define AHT20_H

#include <stdint.h>

#include "i2c.h"

class aht20 {
public:
  aht20(i2c& device);

  bool busy();
  bool calibrated();
  void calibrate();
  void reset();

  uint8_t measure(double& T, double& H);

private:
  uint8_t calculate_CRC(const uint8_t* data, uint8_t count);
  uint8_t measure(uint32_t& T, uint32_t& H);
  uint8_t status();

private:
  i2c i2c_device;

private:
  // Device address.
  static constexpr uint8_t ADDRESS = 0x38;

  // Communication parameters.
  static constexpr uint8_t STATUS = 0x71;
  static constexpr uint8_t SOFT_RESET = 0xBA;

  static constexpr uint8_t CALIBRATE = 0xBE;
  static constexpr uint8_t CALIBRATE_PARAM1 = 0x08;
  static constexpr uint8_t CALIBRATE_PARAM2 = 0x00;

  static constexpr uint8_t TRIGGER = 0xAC;
  static constexpr uint8_t TRIGGER_PARAM1 = 0x33;
  static constexpr uint8_t TRIGGER_PARAM2 = 0x00;

  // Bit states.
  static constexpr uint8_t BUSY = 0x80;
  static constexpr uint8_t CALIBRATED = 0x08;

  // Timing constants (milliseconds)
  static constexpr uint8_t POWER_ON_DELAY = 40;
  static constexpr uint8_t INIT_WAIT = 10;
  static constexpr uint8_t MEASURE_WAIT = 80;
  static constexpr uint8_t SOFT_RESET_WAIT = 20;
};

#endif
