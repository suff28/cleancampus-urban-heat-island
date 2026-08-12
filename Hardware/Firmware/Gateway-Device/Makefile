TARGET = main

BUILD_DIR   = build
SOURCE_DIR  = source
INCLUDE_DIR = include

PREFIX = arm-none-eabi-
CXX = $(PREFIX)g++
CC  = $(PREFIX)gcc
AS  = $(PREFIX)gcc -x assembler-with-cpp
CP  = $(PREFIX)objcopy
SZ  = $(PREFIX)size

S_SOURCES   = $(wildcard $(SOURCE_DIR)/*.s)
C_SOURCES   = $(wildcard $(SOURCE_DIR)/*.c)
CXX_SOURCES = $(wildcard $(SOURCE_DIR)/*.cpp)

S_INCLUDES   =
C_INCLUDES   = -I$(INCLUDE_DIR) -I$(INCLUDE_DIR)/CMSIS
CXX_INCLUDES = -I$(INCLUDE_DIR) -I$(INCLUDE_DIR)/CMSIS

S_DEFS   =
C_DEFS   = -DSTM32G031xx
CXX_DEFS = -DSTM32G031xx

MCU = -mcpu=cortex-m0plus -mthumb -mfloat-abi=soft

SFLAGS   = $(MCU) $(S_DEFS) $(S_INCLUDES) --specs=nano.specs -MMD -MP
CFLAGS   = $(MCU) $(C_DEFS) $(C_INCLUDES) -std=gnu11 -Og -Wall -fdata-sections -ffunction-sections --specs=nano.specs -MMD -MP -Wa,-a,-ad,-alms=$(@:.o=.lst)
CXXFLAGS = $(MCU) $(CXX_DEFS) $(CXX_INCLUDES) -std=gnu++17 -Og -Wall -fdata-sections -ffunction-sections -fno-use-cxa-atexit -fstack-usage -fno-exceptions -fno-rtti --specs=nano.specs -MMD -MP -Wa,-a,-ad,-alms=$(@:.o=.lst)

DEBUG = 0
ifeq ($(DEBUG), 1)
SFLAGS   += -g
CFLAGS   += -g
CXXFLAGS += -g
endif

LIBS = -lc -lm -lstdc++ -lsupc++
LSCRIPT = STM32G031F8PX_FLASH.ld
LFLAGS = $(MCU) --specs=nano.specs --specs=nosys.specs -T$(LSCRIPT) -Wl,-Map=$(BUILD_DIR)/$(TARGET).map -Wl,--gc-sections -Wl,--start-group $(LIBS) -Wl,--end-group -u_printf_float


# Object files to build from CPP source files. Set the search path.
OBJECTS = $(addprefix $(BUILD_DIR)/,$(notdir $(CXX_SOURCES:.cpp=.o)))
vpath %.cpp $(sort $(dir $(CXX_SOURCES)))

# Object files to build from C source files. Set the search path.
OBJECTS += $(addprefix $(BUILD_DIR)/,$(notdir $(C_SOURCES:.c=.o)))
vpath %.c $(sort $(dir $(C_SOURCES)))

# Add object files to build from S source files. Set the search path.
OBJECTS += $(addprefix $(BUILD_DIR)/,$(notdir $(S_SOURCES:.s=.o)))
vpath %.s $(sort $(dir $(S_SOURCES)))


.PHONY: all flash options tags clean

all: $(BUILD_DIR)/$(TARGET).hex $(BUILD_DIR)/$(TARGET).bin flash

$(BUILD_DIR):
	mkdir $@

$(BUILD_DIR)/%.o: %.s Makefile | $(BUILD_DIR)
	@echo
	@echo Compiling $<
	$(AS) $(SFLAGS) -c $< -o $@

$(BUILD_DIR)/%.o: %.c Makefile | $(BUILD_DIR)
	@echo
	@echo Compiling $<
	$(CC) $(CFLAGS) -c $< -o $@

$(BUILD_DIR)/%.o: %.cpp Makefile | $(BUILD_DIR)
	@echo
	@echo Compiling $<
	$(CXX) $(CXXFLAGS) -c $< -o $@


$(BUILD_DIR)/$(TARGET).elf: $(OBJECTS) Makefile
	@echo
	@echo Building $@
	$(CXX) $(OBJECTS) $(LFLAGS) -o $@
	$(SZ) -d -B $@

$(BUILD_DIR)/%.hex: $(BUILD_DIR)/%.elf | $(BUILD_DIR)
	@echo
	@echo Building $@
	$(CP) -O ihex $< $@

$(BUILD_DIR)/%.bin: $(BUILD_DIR)/%.elf | $(BUILD_DIR)
	@echo
	@echo Building $@
	$(CP) -O binary -S $< $@


flash: $(BUILD_DIR)/$(TARGET).elf
	@echo
	@echo Flashing $<
	openocd -f st_nucleo_g0.cfg -c "program $< verify reset exit"

options:
	openocd -f st_nucleo_g0.cfg -c "init" -c "stm32g0x option_write 0 0x20 0x04000000 0x04000000" -c "exit"
	openocd -d0 -f st_nucleo_g0.cfg -c "init" -c "stm32g0x option_load 0" -c "exit"
	openocd -d0 -f st_nucleo_g0.cfg -c "init" -c "stm32g0x option_read 0 0x20" -c "exit"
#	@echo Read option byte register FLASH_OPTR from AHB/FLASH
#	openocd -d0 -f st_nucleo_g0.cfg -c "init" -c "mdw 0x40022020" -c "exit"
#	@echo Read option byte from flash memory
#	openocd -d0 -f st_nucleo_g0.cfg -c "init" -c "mdw 0x1FFF7800" -c "exit"

tags:
	ctags --c++-kinds=+px --recurse -e ./source ./include ./include/CMSIS /usr/include/newlib/nano /usr/lib/arm-none-eabi/include /usr/lib/gcc/arm-none-eabi/13.2.1/include /usr/lib/gcc/arm-none-eabi/13.2.1/include-fixed

clean:
	rm -fR $(BUILD_DIR)
	rm -f TAGS

-include $(wildcard $(BUILD_DIR)/*.d)
