/*
 * USART device driver for STM32G031.
 *
 * Copyright (c) 2025 Bora Eryilmaz
 */

#ifndef SERIAL_H
#define SERIAL_H

#include <cstdint>

#include "stm32g0xx.h"
#include "algorithm.h"

class Serial {
public:
  Serial(USART_TypeDef* usart, uint32_t baud_rate);

  void open(void) const;
  void close(void) const;

  bool is_empty() const;

  uint8_t read(char& c);
  uint8_t write(char c);
  uint8_t write(const char* buffer, uint8_t count);

  uint8_t irq_receive();
  uint8_t irq_transmit();

private:
  void configUSART1Ports() const;
  void configUSART2Ports() const;

  USART_TypeDef* _usart;
  uint32_t _baud_rate;

  RingBuffer _tx_buffer;
  RingBuffer _rx_buffer;
};

#endif
