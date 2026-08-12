/*
 * I2C API for STM32G031 and other I2C devices.
 *
 * Copyright (c) 2024-2026 Bora Eryilmaz
 */

#include "stm32g0xx.h"

#include "i2c.h"

i2c::i2c() {
  open();
}

void i2c::open(void) const {
  RCC->IOPENR |= RCC_IOPENR_GPIOBEN;

  // Select alternate function AF6 (I2C1 SCL) for PB6 and AF6 (I2C1 SDA) for PB7.
  GPIOB->AFR[0] &= ~GPIO_AFRL_AFSEL6 & ~GPIO_AFRL_AFSEL7; // AF6 for both PB6 and PB7.
  GPIOB->AFR[0] |= GPIO_AFRL_AFSEL6_2 | GPIO_AFRL_AFSEL6_1 | GPIO_AFRL_AFSEL7_2 | GPIO_AFRL_AFSEL7_1;

  GPIOB->OTYPER |= GPIO_OTYPER_OT6 | GPIO_OTYPER_OT7; // Output open-drain.

  GPIOB->PUPDR &= ~GPIO_PUPDR_PUPD6 & ~GPIO_PUPDR_PUPD7; // No pull-up, pull-down.

  GPIOB->OSPEEDR &= ~GPIO_OSPEEDR_OSPEED6 & ~GPIO_OSPEEDR_OSPEED7; // High speed.
  GPIOB->OSPEEDR |= GPIO_OSPEEDR_OSPEED6_1 | GPIO_OSPEEDR_OSPEED7_1;

  GPIOB->MODER &= ~GPIO_MODER_MODE6 & ~GPIO_MODER_MODE7; // Alternate function mode.
  GPIOB->MODER |= GPIO_MODER_MODE6_1 | GPIO_MODER_MODE7_1;

  RCC->CCIPR |= RCC_CCIPR_I2C1SEL_1; // HSI16 clock.
  RCC->APBENR1 |= RCC_APBENR1_I2C1EN; // Enable I2C clock.

  I2C1->CR1 &= ~I2C_CR1_PE; // Disable the I2C peripheral.
  I2C1->CR1 &= ~I2C_CR1_ANFOFF; // Analog noise filter enabled.
  I2C1->CR1 &= ~I2C_CR1_DNF; // Digital noise filter disabled.

  // I2C timings for Standard-mode (400 kHz).
  I2C1->TIMINGR |= (0x01 << I2C_TIMINGR_PRESC_Pos);
  I2C1->TIMINGR |= (0x09 << I2C_TIMINGR_SCLL_Pos);
  I2C1->TIMINGR |= (0x03 << I2C_TIMINGR_SCLH_Pos);
  I2C1->TIMINGR |= (0x02 << I2C_TIMINGR_SDADEL_Pos);
  I2C1->TIMINGR |= (0x03 << I2C_TIMINGR_SCLDEL_Pos);

  I2C1->CR1 &= ~I2C_CR1_NOSTRETCH; // Cleared in master mode.
  I2C1->CR1 |= I2C_CR1_PE; // Enable the I2C peripheral.
}

void i2c::close(void) const {
  I2C1->CR1 &= ~I2C_CR1_PE; // Disable the I2C peripheral.
  RCC->APBENR1 &= ~RCC_APBENR1_I2C1EN; // Disable I2C clock.
}

uint8_t i2c::read(uint8_t address, uint8_t* data, uint8_t size) {
  I2C1->CR2 &= ~I2C_CR2_ADD10; // 7-bit mode
  I2C1->CR2 |= (address << 1); // Slave address in SADD[7:1]
  I2C1->CR2 |= I2C_CR2_RD_WRN; // Read transfer
  I2C1->CR2 |= I2C_CR2_HEAD10R; // 7-bit read
  I2C1->CR2 |= (size << I2C_CR2_NBYTES_Pos) & I2C_CR2_NBYTES_Msk;
  I2C1->CR2 |= I2C_CR2_AUTOEND;

  // Start reading.
  I2C1->CR2 |= I2C_CR2_START;
  for (uint8_t i = 0; i < size; i++) {
    while ((I2C1->ISR & I2C_ISR_RXNE) == 0) {
    }
    data[i] = I2C1->RXDR;
  }
  I2C1->CR2 &= ~(I2C_CR2_NBYTES | I2C_CR2_SADD);
  return 0;
}

uint8_t i2c::write(uint8_t address, const uint8_t* data, uint8_t size) {
  I2C1->CR2 &= ~I2C_CR2_ADD10; // 7-bit mode
  I2C1->CR2 |= (address << 1) & I2C_CR2_SADD; // Slave address in SADD[7:1]
  I2C1->CR2 &= ~I2C_CR2_RD_WRN; // Write transfer
  I2C1->CR2 |= I2C_CR2_HEAD10R; // 7-bit read
  I2C1->CR2 |= (size << I2C_CR2_NBYTES_Pos) & I2C_CR2_NBYTES_Msk;
  I2C1->CR2 |= I2C_CR2_AUTOEND;

  // Start sending.
  I2C1->CR2 |= I2C_CR2_START;
  for (uint8_t i = 0; i < size; i++) {
    while ((I2C1->ISR & I2C_ISR_TXIS) == 0) {
    }
    I2C1->TXDR = data[i];
  }
  I2C1->CR2 &= ~(I2C_CR2_NBYTES | I2C_CR2_SADD);
  return 0;
}
