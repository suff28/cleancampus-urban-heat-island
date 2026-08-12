/**
 * Copyright (c) 2024-2026 Bora Eryilmaz
 */

#include "main.h"
#include "util.h"
#include "algorithm.h"
#include "usart.h"
#include "rylr998.h"
#include "aht20.h"
#include "adc.h"
#include "rtc.h"

#include <stdio.h>
#include <string.h>
#include <string>

// Communication loop settings
constexpr uint32_t Ts1 = 100; // ms
uint32_t current_time1 = 0;
uint32_t last_time1 = 0;

// Sensor loop settings
constexpr uint32_t Ts2 = 100; // ms
uint32_t current_time2 = 0;
uint32_t last_time2 = 0;

// State
enum class State {IDLE, RECEIVING, PROCESSING, ERROR};

// Gateway
constexpr uint16_t GATEWAY = 100;

// Serial communication
Serial usart1{USART1, 57600};  // Laptop
Serial usart2{USART2, 115200}; // Lora

// LORA device
rylr998 lora{usart2};

// Sleep mode
RTClock rtc{};
constexpr uint16_t sleepFor = 300; // 5 min

extern "C" void USART1_IRQHandler(void) {
    if ((USART1->ISR & USART_ISR_RXNE_RXFNE) == USART_ISR_RXNE_RXFNE) {
        usart1.irq_receive();
    }

    if ((USART1->ISR & USART_ISR_TXE_TXFNF) == USART_ISR_TXE_TXFNF) {
        usart1.irq_transmit();
    }
}

extern "C" void USART2_IRQHandler(void) {
    if ((USART2->ISR & USART_ISR_RXNE_RXFNE) == USART_ISR_RXNE_RXFNE) {
        usart2.irq_receive();
    }

    if ((USART2->ISR & USART_ISR_TXE_TXFNF) == USART_ISR_TXE_TXFNF) {
        usart2.irq_transmit();
    }
}

/**
 * Computer -> uC communication
 *
 * Passes through all incoming serial data from the computer to the LoRa device
 * and echoes it back to the computer.
 */
void update1() {
    constexpr uint8_t SIZE = 64;
    static char command[SIZE];
    static uint8_t len = 0;

    static State state = State::IDLE;

    constexpr char EOD = '\r'; // Screen utility sends '\r' upon pressing Enter.
    constexpr char EOS = '\0';

    char c;
    switch (state) {
    case State::IDLE:
        if ((usart1.read(c) == 0) && (c != EOD)) {
            command[len++] = c;
            usart1.write(c); // Echo
            state = State::RECEIVING;
        }
        break;

    case State::RECEIVING:
        while (usart1.read(c) == 0) {
            if (c == EOD) {
                command[len] = EOS; // Overwrite with end of string marker.
                state = State::PROCESSING;
            } else if (len < SIZE) {
                command[len++] = c;
                usart1.write(c); // Echo
            } else {
                state = State::ERROR;
            }
        }
        break;

    case State::PROCESSING:
        usart1.write("\r\n", 2); // New line
        lora.command(command); // Send commands to the LoRa device.

        state = State::IDLE;
        len = 0;
        break;

    case State::ERROR:
        state = State::IDLE;
        len = 0;
        break;
    }
}

/**
 * LoRa -> uC serial communication
 *
 * Passes through all incoming serial data from the LoRa device to computer.
 */
void update2() {
    static State state = State::IDLE;

    constexpr uint8_t SIZE = 64;
    static char result[SIZE];
    static uint8_t len = 0;

    constexpr char EOD = '\n'; // LoRa device sends '\r\n' at end of responses.
    constexpr char EOS = '\0';

    char c;
    switch (state) {
    case State::IDLE:
        if ((usart2.read(c) == 0) && (c != EOD)) {
            result[len++] = c;
            state = State::RECEIVING;
        }
        break;

    case State::RECEIVING:
        while (usart2.read(c) == 0) {
            if (c == EOD) {
                result[len-1] = EOS; // Overwrite '\r' with end of string marker.
                state = State::PROCESSING;
            } else if (len < SIZE) {
                result[len++] = c;
            } else {
                state = State::ERROR;
            }
        }
        break;

    case State::PROCESSING:
        usart1.write(result, strlen(result)); // Echo valid messages to the computer.
        usart1.write("\r\n", 2);

        state = State::IDLE;
        len = 0;
        break;

    case State::ERROR:
        state = State::IDLE;
        len = 0;
        break;
    }
}

void get_sensor_data(adc& adc1, aht20& sensor, double& T, double& H, double&Vbat, double& Tmcu) {
    sensor.measure(T, H);
    Vbat = adc1.read_battery_voltage();
    Tmcu = adc1.read_temperature();
}

void enable_watchdog() {
    IWDG->KR = 0x0000CCCC; // Start IWDG.
    IWDG->KR = 0x00005555; // Enable register access.

    while ((IWDG->SR & IWDG_SR_PVU) == IWDG_SR_PVU) {
        // Wait until PVU is reset.
    }
    IWDG->PR = IWDG_PR_PR_2 | IWDG_PR_PR_1; // Set prescaler divider to 256.

    while ((IWDG->SR & IWDG_SR_RVU) == IWDG_SR_RVU) {
        // Wait until RVU is reset.
    }
    IWDG->RLR = 0x400; // 8*(32768/256) = 1024 --> 8 sec watchdog timer.

    IWDG->KR = 0x0000AAAA; //  Refresh the counter with RL register value.
}

void reset_watchdog() {
    IWDG->KR = 0x0000AAAA; // Refresh the counter with RL register value.
}

int main() {
    // Configure SysTick to generate an interrupt every millisecond.
    SysTick_Config(SystemCoreClock / 1000);

    // I2C and sensor setup.
    i2c i2c1{};
    delay_ms(200);
    aht20 sensor(i2c1);

    // ADC
    adc adc1;
    adc1.start();

    // Serial
    usart1.open();
    usart2.open();

    // LoRa
    lora.reset();
    //lora.set_address(102);

    // RTC sleep
    rtc.init();
    rtc.auto_wakeup(sleepFor);

    char msg[64];
    double T = 0;
    double H = 0;
    double Vbat = 0;
    double Tmcu = 0;

    sprintf(msg, "Entering main loop at %ld\r\n", millis());
    usart1.write(msg, strlen(msg));

    enable_watchdog();

    while (true) {
        reset_watchdog();

        // Communication loop
        current_time1 = millis(); // ms
        if (current_time1 - last_time1 >= Ts1) {
            update1();
            update2();

            last_time1 = current_time1;
        }
        
        // Sensor loop
        current_time2 = millis(); // ms
        if (current_time2 - last_time2 >= Ts2) {
            lora.test(); // Wake up LoRa
            delay_ms(10);
            lora.set_mode(0); // Transceiver mode

            get_sensor_data(adc1, sensor, T, H, Vbat, Tmcu);

            sprintf(msg, "T[C]: %4.1f  Tmcu[C]: %4.1f  H[%%RH]: %4.1f  Vbat[V]: %5.3f\r\n", T, Tmcu, H, Vbat);
            usart1.write(msg, strlen(msg));

            sprintf(msg, "T:%4.1f H:%4.1f V:%5.3f", T, H, Vbat);
            lora.send_data(GATEWAY, msg); // Send to Gateway.

            sprintf(msg, "Going to sleep on %ld.\r\n", millis());
            usart1.write(msg, strlen(msg));

            lora.set_mode(1); // Sleep mode
            delay_ms(10);
            rtc.sleep();

            sprintf(msg, "Woke up on %ld.\r\n", millis());
            usart1.write(msg, strlen(msg));

            last_time2 = current_time2;
        }
    }
}
