/*
 * RM3100-CB magnetometer device driver.
 *
 * Copyright (c) 2024 Bora Eryilmaz
 */

#include <cstdint>

#include "rm3100.h"

rm3100cb::rm3100cb(const i2c& device, uint8_t address) : _device(device), _address(address) {
}

rm3100cb::~rm3100cb() {
}

/*
 * Read device ID.
 */
uint8_t rm3100cb::readID() {
  uint8_t cmd[] = {REVID};
  _device.write(_address, cmd, sizeof(cmd));

  uint8_t data[1]{};
  _device.read(_address, data, sizeof(data));

  return data[0];
}

/*
 * Initiate a single measurement.
 * Wait until all measurements are available using the status() command.
 */
uint8_t rm3100cb::poll() {
  uint8_t cmd[] = {POLL, 0x70};
  return _device.write(_address, cmd, sizeof(cmd));
}

/*
 * Status of DRDY.
 * Returns 0x80 when data is available, 0x00 otherwise.
 */
bool rm3100cb::status() {
  uint8_t cmd[] = {STATUS};
  _device.write(_address, cmd, sizeof(cmd));

  uint8_t data[1]{};
  _device.read(_address, data, sizeof(data));
  return ((data[0] & 0x80) == 0x80);
}

uint8_t rm3100cb::measure(int32_t& x,  int32_t& y, int32_t& z) {
  // Poll for a single measurement and wait until data is available.
  uint8_t flag = poll();
  while (!status()) {
  }

  uint8_t cmd[] = {MX};
  _device.write(_address, cmd, sizeof(cmd));

  // Reading 9 bytes will read data for X, Y, and Z axes.
  uint8_t data[9]{};
  _device.read(_address, data, sizeof(data));

  // Convert from 24-bit to 32-bit 2's complement value.
  constexpr int32_t negBit = (1 << 23);

  x = ((int32_t)data[0] << 16) | ((int32_t)data[1] << 8) | (int32_t)data[2];
  if ((x & negBit) == negBit) {
    x |= (int32_t)0xFF000000; // Make 32-bit negative value.
  }

  y = ((int32_t)data[3] << 16) | ((int32_t)data[4] << 8) | (int32_t)data[5];
  if ((y & negBit) == negBit) {
    y |= (int32_t)0xFF000000;
  }

  z = ((int32_t)data[6] << 16) | ((int32_t)data[7] << 8) | (int32_t)data[8];
  if ((z & negBit) == negBit) {
    z |= (int32_t)0xFF000000;
  }

  return flag;
}
