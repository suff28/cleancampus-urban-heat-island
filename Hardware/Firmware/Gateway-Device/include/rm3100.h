/*
 * RM3100-CB magnetometer device driver.
 *
 * Copyright (c) 2024 Bora Eryilmaz
 */

#ifndef RM3100_H
#define RM3100_H

#include <cstdint>

#include "i2c.h"

class rm3100cb {
public:
  rm3100cb(const i2c& device, uint8_t address);
  ~rm3100cb();

  uint8_t readID();
  uint8_t poll();
  bool status();
  uint8_t measure(int32_t& x,  int32_t& y, int32_t& z);

private:
  i2c _device;
  const uint8_t _address;

  // RM3100-CB parameters
  static constexpr uint32_t POLL = 0x00;
  static constexpr uint32_t MX = 0x24;
  static constexpr uint32_t STATUS = 0x34;
  static constexpr uint8_t REVID = 0x36;

};

#endif
