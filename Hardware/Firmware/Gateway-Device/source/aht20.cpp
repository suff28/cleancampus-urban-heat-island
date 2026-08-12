/*
 * AHT20 temperature and humidity sensor device driver.
 *
 * Copyright (c) 2025-2026 Bora Eryilmaz
 */

#include "stm32g0xx.h"

#include "util.h"
#include "aht20.h"

aht20::aht20(i2c& device) : i2c_device(device) {
  delay_ms(POWER_ON_DELAY);
}

bool aht20::busy() {
  return ((status() & BUSY) == BUSY);
}

bool aht20::calibrated() {
  return ((status() & CALIBRATED) == CALIBRATED);
}

void aht20::calibrate() {
  constexpr uint8_t cmd[] = {CALIBRATE, CALIBRATE_PARAM1, CALIBRATE_PARAM2};
  i2c_device.write(ADDRESS, cmd, sizeof(cmd));
  delay_ms(INIT_WAIT);
}

void aht20::reset() {
  constexpr uint8_t cmd[] = {SOFT_RESET};
  i2c_device.write(ADDRESS, cmd, sizeof(cmd));
  delay_ms(SOFT_RESET_WAIT);
}

uint8_t aht20::measure(double& T, double& H) {
  uint32_t Ti;
  uint32_t Hi;
  uint8_t st = measure(Ti, Hi);

  T = (double)Ti * 200.0 / 0x100000 - 50.0; // C
  H = (double)Hi * 100.0 / 0x100000; // %RH

  return st;
}

uint8_t aht20::calculate_CRC(const uint8_t* data, uint8_t count) {
  RCC->AHBENR |= RCC_AHBENR_CRCEN;

  CRC->CR |= CRC_CR_POLYSIZE_1; // 8-bit polynomial.
  CRC->POL = 0x31; // x^8 + (x^5 + x^4 + 1).

  CRC->INIT = 0xFF; // Initial value.
  CRC->CR |= CRC_CR_RESET;

  for (uint8_t i = 0; i < count; i++) {
    *(volatile uint8_t*)&CRC->DR = data[i]; // 8-bit access to 32-bit DR register.
  }
  return CRC->DR;
}

uint8_t aht20::status() {
  constexpr uint8_t cmd[] = {STATUS};
  i2c_device.write(ADDRESS, cmd, sizeof(cmd));

  uint8_t state[1]{};
  i2c_device.read(ADDRESS, state, sizeof(state));
  return state[0];
}

uint8_t aht20::measure(uint32_t& T, uint32_t& H) {
  // Calibrate the sensor, if needed.
  if (!calibrated()) {
    calibrate();
  }

  uint8_t cmd[] = {TRIGGER, TRIGGER_PARAM1, TRIGGER_PARAM2};
  i2c_device.write(ADDRESS, cmd, sizeof(cmd));

  // Wait until the measurement is complete.
  delay_ms(MEASURE_WAIT);
  uint8_t state[1];

  constexpr uint32_t timeout = 40; // ms
  const uint32_t start = millis();

  while (true) {
    i2c_device.read(ADDRESS, state, sizeof(state));

    if ((state[0] & BUSY) == 0) {
      // Measurement is complete.
      break;
    }

    if ((millis() - start) > timeout) {
      // Measurement failed.
      return -1;
    }
    delay_ms(2);
  }

  // Reading 7 bytes will read data for humidity, temperature, and CRC.
  uint8_t data[7]{};
  i2c_device.read(ADDRESS, data, sizeof(data));

  H = ((uint32_t)data[1] << 12) | ((uint32_t)data[2] << 4) | ((uint32_t)data[3] >> 4);
  T = (((uint32_t)data[3] & 0x0F) << 16) | ((uint32_t)data[4] << 8) | (uint32_t)data[5];

  const uint8_t crc = data[6];
  return (calculate_CRC(data, 6) == crc) ? 0 : -1;
}
