/**
 * Ring buffer suitable for microcontrollers.
 *
 * Copyright (c) 2026 Bora Eryilmaz
 */

#include "algorithm.h"

RingBuffer::RingBuffer(): _write_index{0}, _read_index{0} {
}

bool RingBuffer::is_empty() const {
  return (_read_index == _write_index);
}

bool RingBuffer::is_full() const {
  return (_read_index == ((_write_index + 1) & MASK));
}

uint8_t RingBuffer::write(uint8_t data) {
  const uint8_t next = (_write_index + 1) & MASK; // Uses & for wrapping.
  if (_read_index == next) {
    return -1; // full
  }

  // Store new value before updating the write index.
  _buffer[_write_index] = data;
  _write_index = next;
  return 0; // success
}

uint8_t RingBuffer::read(uint8_t& data) {
  if (_read_index == _write_index) {
    return -1; // empty
  }

  data = _buffer[_read_index];
  _read_index = (_read_index + 1) & MASK; // Uses & for wrapping.
  return 0; // sucess
}

void RingBuffer::clear() {
  _write_index = _read_index;
}
