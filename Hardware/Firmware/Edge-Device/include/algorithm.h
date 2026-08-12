/**
 * Ring buffer suitable for microcontrollers.
 *
 * Copyright (c) 2026 Bora Eryilmaz
 */

#ifndef ALGORITHM_H
#define ALGORITHM_H

#include <stdint.h>

class RingBuffer {
public:
  RingBuffer();

  bool is_empty() const;
  bool is_full() const;

  uint8_t write(uint8_t data);
  uint8_t read(uint8_t& data);

  void clear();

private:
  static constexpr uint16_t BUFFER_LENGTH = 256; // 2^n
  static constexpr uint16_t MASK = BUFFER_LENGTH - 1;

  uint8_t _buffer[BUFFER_LENGTH];
  volatile uint8_t _write_index;
  volatile uint8_t _read_index;
};

#endif
