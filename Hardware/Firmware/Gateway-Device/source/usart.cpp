/**
 * USART device driver for STM32G031.
 *
 * Copyright (c) 2025-2026 Bora Eryilmaz
 */

#include <cstdint>

#include "usart.h"
#include "util.h"

Serial::Serial(USART_TypeDef* usart, uint32_t baud_rate)
  :_usart(usart), _baud_rate(baud_rate), _tx_buffer{}, _rx_buffer{} {
}

void Serial::open() const {
  // Configure ports
  if (_usart == USART1) {
    configUSART1Ports();
  } else if (_usart == USART2) {
    configUSART2Ports();
  }

  // Set 1 start bit, 8 data bits, 1 stop bit, no parity, oversampling by 16, no FIFO.
  _usart->CR1 &= ~USART_CR1_UE; // Disable USART
  _usart->CR1 &= ~USART_CR1_M & ~USART_CR1_OVER8 & ~USART_CR1_PCE & ~USART_CR1_FIFOEN;
  _usart->CR2 &= ~USART_CR2_STOP;

  // Set baud rate.
  uint32_t USARTDIV = SystemCoreClock / _baud_rate;
  _usart->BRR = USARTDIV;

  // Enable USART, transmission, and receiver.
  _usart->CR1 |= USART_CR1_TE | USART_CR1_RE | USART_CR1_UE;

  // Enable receive interrupt.
  _usart->CR1 |= USART_CR1_RXNEIE_RXFNEIE;

  // Disable transmit interrupt.
  _usart->CR1 &= ~USART_CR1_TXEIE_TXFNFIE;

  if (_usart == USART1) {
    NVIC_EnableIRQ(USART1_IRQn);
  } else if (_usart == USART2) {
    NVIC_EnableIRQ(USART2_IRQn);
  }
}

void Serial::close() const {
  _usart->CR1 &= ~USART_CR1_UE; // Disable USART.

  if (_usart == USART1) {
    NVIC_DisableIRQ(USART1_IRQn);
  } else if (_usart == USART2) {
    NVIC_DisableIRQ(USART2_IRQn);
  }
}

bool Serial::is_empty() const {
  return _rx_buffer.is_empty();
}

/**
 * Transmit data stored in the output (TX) buffer.
 *
 * Return -1 if the buffer is empty before reading the data.
 */
uint8_t Serial::irq_transmit() {
  uint8_t c;
  uint8_t status = _tx_buffer.read(c);

  if (status == 0) {
    _usart->TDR = c;
  } else {
    _usart->CR1 &= ~USART_CR1_TXEIE_TXFNFIE; // Disable transmit interrupt.
  }

  return status;
}

/**
 * Save data to be transmitted into the output (TX) buffer.
 *
 * Return the number of items written.
 */
uint8_t Serial::write(const char* buffer, uint8_t len) {
  uint8_t i = 0;

  while ((i < len) && (_tx_buffer.write((uint8_t)buffer[i]) == 0)) {
    i++;
  }

  // Enable transmit interrupt. Will trigger interrupt since TDR should be empty.
  _usart->CR1 |= USART_CR1_TXEIE_TXFNFIE;

  return i;
}

/**
 * Save a single byte of data to be transmitted into the output (TX) buffer.
 *
 * Return -1 if the buffer is full before saving the data.
 */
uint8_t Serial::write(char c) {
  uint8_t status = _tx_buffer.write((uint8_t)c);

  if (status == 0) {
    // Enable transmit interrupt. Will trigger interrupt since TDR should be empty.
    _usart->CR1 |= USART_CR1_TXEIE_TXFNFIE;
  }

  return status;
}

/**
 * Save received data into the input (RX) buffer.
 *
 * Return -1 if the buffer is full before saving the data.
 */
uint8_t Serial::irq_receive() {
  return _rx_buffer.write(_usart->RDR);
}

/**
 * Read a single byte of saved data from the input (RX) buffer.
 *
 * Return -1 if the buffer is empty before reading the data.
 */
uint8_t Serial::read(char& c) {
  uint8_t v;
  uint8_t status = _rx_buffer.read(v);

  if (status == 0) {
    c = (char)v;
  }

  return status;
}

void Serial::configUSART1Ports() const {
  RCC->IOPENR |= RCC_IOPENR_GPIOAEN; // Enable GPIOA clock.

  // Remap PA11 as PA9 and PA12 as PA10.
  RCC->APBENR2 |= RCC_APBENR2_SYSCFGEN; // Enable SYSCFG clock.
  SYSCFG->CFGR1 |= SYSCFG_CFGR1_PA11_RMP | SYSCFG_CFGR1_PA12_RMP;

  // Select alternate function AF1 (USART1_TX) for PA9 and AF1 (USART1_RX) for PA10.
  GPIOA->AFR[1] &= ~GPIO_AFRH_AFSEL9 & ~GPIO_AFRH_AFSEL10; // Reset value (0000).
  GPIOA->AFR[1] |= GPIO_AFRH_AFSEL9_0 | GPIO_AFRH_AFSEL10_0; // AF1 (0000 -> 0001).

  GPIOA->OTYPER &= ~GPIO_OTYPER_OT9 & ~GPIO_OTYPER_OT10; // Output push-pull, reset value (0)

  // Pull-up for TX line. No pull-up, pull-down for RX line.
  GPIOA->PUPDR &= ~GPIO_PUPDR_PUPD9 & ~GPIO_PUPDR_PUPD10; // Reset value (00): No pull-up or pull-down
  GPIOA->PUPDR |= GPIO_PUPDR_PUPD9_0; // Pull-up (00 -> 01)

  GPIOA->OSPEEDR &= ~GPIO_OSPEEDR_OSPEED9 & ~GPIO_OSPEEDR_OSPEED10; // Reset value (00)
  GPIOA->OSPEEDR |= GPIO_OSPEEDR_OSPEED9_0 | GPIO_OSPEEDR_OSPEED10_0; // Low speed (00 -> 01)

  GPIOA->MODER |= GPIO_MODER_MODE9 | GPIO_MODER_MODE10; // Reset value (11)
  GPIOA->MODER &= ~GPIO_MODER_MODE9_0 & ~GPIO_MODER_MODE10_0; // AF mode (11 -> 10)

  RCC->APBENR2 |= RCC_APBENR2_USART1EN; // Enable USART1 clock.
}

void Serial::configUSART2Ports() const {
  RCC->IOPENR |= RCC_IOPENR_GPIOAEN; // Enable GPIOA clock.

  // Select alternate function AF1 (USART2_TX) for PA2 and AF1 (USART2_RX) for PA3.
  GPIOA->AFR[0] &= ~GPIO_AFRL_AFSEL2 & ~GPIO_AFRL_AFSEL3; // Reset value (0000).
  GPIOA->AFR[0] |= GPIO_AFRL_AFSEL2_0 | GPIO_AFRL_AFSEL3_0; // AF1 (0000 -> 0001).

  GPIOA->OTYPER &= ~GPIO_OTYPER_OT2 & ~GPIO_OTYPER_OT3; // Output push-pull, reset value (0)

  // Pull-up for TX line. No pull-up, pull-down for RX line.
  GPIOA->PUPDR &= ~GPIO_PUPDR_PUPD2 & ~GPIO_PUPDR_PUPD3; // Reset value (00): No pull-up or pull-down
  GPIOA->PUPDR |= GPIO_PUPDR_PUPD2_0; // Pull-up (00 -> 01)

  GPIOA->OSPEEDR &= ~GPIO_OSPEEDR_OSPEED2 & ~GPIO_OSPEEDR_OSPEED3; // Reset value (00)
  GPIOA->OSPEEDR |= GPIO_OSPEEDR_OSPEED2_0 | GPIO_OSPEEDR_OSPEED3_0; // Low speed (00 -> 01)

  GPIOA->MODER |= GPIO_MODER_MODE2 | GPIO_MODER_MODE3; // Reset value (11)
  GPIOA->MODER &= ~GPIO_MODER_MODE2_0 & ~GPIO_MODER_MODE3_0; // AF mode (11 -> 10)

  RCC->APBENR1 |= RCC_APBENR1_USART2EN; // Enable USART2 clock.
}
